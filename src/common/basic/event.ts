import { onUnexpectedError } from './errors.js';
import { once as onceFun } from './functional.js';
import { Disposable, DisposableStore, type IDisposable, toDisposable } from './lifecycle.js';
import { LinkedList } from './linkedList.js';
import { StopWatch } from './stopwatch.js';

// -----------------------------------------------------------------------------------------------------------------------
// 取消注释下一行可在带有监听器的 emitter 被销毁时打印警告，这通常是代码异味的信号。
// -----------------------------------------------------------------------------------------------------------------------
let _enableDisposeWithListenerWarning = false;
_enableDisposeWithListenerWarning = Boolean("FALSE"); // causes a linter warning so that it cannot be pushed

// -----------------------------------------------------------------------------------------------------------------------
// 取消注释下一行可在快照事件被重复使用且未清理时打印警告。
// See https://github.com/microsoft/vscode/issues/142851
// -----------------------------------------------------------------------------------------------------------------------
let _enableSnapshotPotentialLeakWarning = false;
_enableSnapshotPotentialLeakWarning = Boolean("FALSE"); // causes a linter warning so that it cannot be pushed

export interface Event<T> {
	(listener: (e: T) => any, thisArgs?: any, disposables?: IDisposable[] | DisposableStore): IDisposable;
}

export namespace Event {
	export const None: Event<any> = () => Disposable.None;

	function _addLeakageTraceLogic(options: EmitterOptions) {
		if (_enableSnapshotPotentialLeakWarning) {
			const { onDidAddListener: origListenerDidAdd } = options;
			const stack = Stacktrace.create();
			let count = 0;
			options.onDidAddListener = () => {
				if (++count === 2) {
					console.warn('快照 emitter 很可能被公开使用，应通过 DisposableStore 创建。快照位置如下');
					stack.print();
				}
				origListenerDidAdd?.();
			};
		}
	}

	/**
	 * 根据给定事件创建只触发一次的新事件。
	 *
	 * @param event 新事件的来源事件。
	 */
	export function once<T>(event: Event<T>): Event<T> {
		return (listener, thisArgs = null, disposables?) => {
			// 需要此标志，以防事件在监听器调用期间再次触发
			let didFire = false;
			let result: IDisposable | undefined = undefined;
			result = event(
				(e) => {
					if (didFire) {
						return;
					} else if (result) {
						result.dispose();
					} else {
						didFire = true;
					}

					return listener.call(thisArgs, e);
				},
				null,
				disposables,
			);

			return result;
		};
	}

	/**
	 * 使用 {@link Event.once} 工具将事件转换为 Promise。
	 */
	export function toPromise<T>(event: Event<T>): Promise<T> {
		return new Promise((resolve) => once(event)(resolve));
	}

	function snapshot<T>(event: Event<T>, disposable: DisposableStore | undefined): Event<T> {
		let listener: IDisposable | undefined;

		const options: EmitterOptions | undefined = {
			onWillAddFirstListener() {
				listener = event(emitter.fire, emitter);
			},
			onDidRemoveLastListener() {
				listener?.dispose();
			},
		};

		if (!disposable) {
			_addLeakageTraceLogic(options);
		}

		const emitter = new Emitter<T>(options);

		disposable?.add(emitter);

		return emitter.event;
	}

	/**
	 * 包装一个事件，仅在满足某个条件时才触发。
	 *
	 * *注意*：此函数返回 `Event`，当返回的事件对"第三方"可访问时（如作为公共属性），
	 * 必须传入 `DisposableStore`，否则返回事件上的泄漏监听器会导致原始事件上也产生泄漏。
	 *
	 * @param event 新事件的来源事件。
	 * @param filter 定义条件的过滤函数，返回 true 时事件才会触发。
	 * @param disposable 用于添加新 EventEmitter 的 disposable store。
	 */
	export function filter<T, U>(event: Event<T | U>, filter: (e: T | U) => e is T, disposable?: DisposableStore): Event<T>;
	export function filter<T>(event: Event<T>, filter: (e: T) => boolean, disposable?: DisposableStore): Event<T>;
	export function filter<T, R>(event: Event<T | R>, filter: (e: T | R) => e is R, disposable?: DisposableStore): Event<R>;
	export function filter<T>(event: Event<T>, filter: (e: T) => boolean, disposable?: DisposableStore): Event<T> {
		return snapshot((listener, thisArgs = null, disposables?) => event((e) => filter(e) && listener.call(thisArgs, e), null, disposables), disposable);
	}

	/**
	 * 缓冲事件，直到有监听器注册时才分发。
	 *
	 * *注意*：此函数返回 `Event`，当返回的事件对"第三方"可访问时（如作为公共属性），
	 * 必须传入 `DisposableStore`，否则返回事件上的泄漏监听器会导致原始事件上也产生泄漏。
	 *
	 * @param event 新事件的来源事件。
	 * @param flushAfterTimeout 是否在第一个监听器添加后通过 `setTimeout` 延迟刷新缓冲区。
	 * @param _buffer 内部参数：用于测试的源事件数组。
	 *
	 * @example
	 * ```
	 * // 开始累积事件，当第一个监听器注册后，通过超时刷新事件，
	 * // 这样在超时之前注册的多个监听器都能收到事件
	 * this.onInstallExtension = Event.buffer(service.onInstallExtension, true);
	 * ```
	 */
	export function buffer<T>(event: Event<T>, flushAfterTimeout = false, _buffer: T[] = []): Event<T> {
		let buffer: T[] | null = _buffer.slice();

		let listener: IDisposable | null = event((e) => {
			if (buffer) {
				buffer.push(e);
			} else {
				emitter.fire(e);
			}
		});

		const flush = () => {
			buffer?.forEach((e) => emitter.fire(e));
			buffer = null;
		};

		const emitter = new Emitter<T>({
			onWillAddFirstListener() {
				if (!listener) {
					listener = event((e) => emitter.fire(e));
				}
			},

			onDidAddFirstListener() {
				if (buffer) {
					if (flushAfterTimeout) {
						setTimeout(flush);
					} else {
						flush();
					}
				}
			},

			onDidRemoveLastListener() {
				if (listener) {
					listener.dispose();
				}
				listener = null;
			},
		});

		return emitter.event;
	}

	/**
	 * 使用映射函数将一种类型的事件转换为另一种类型，类似于 `Array.prototype.map`。
	 *
	 * *注意*：此函数返回 `Event`，当返回的事件对"第三方"可访问时（如作为公共属性），
	 * 必须传入 `DisposableStore`，否则返回事件上的泄漏监听器会导致原始事件上也产生泄漏。
	 *
	 * @param event 新事件的来源事件。
	 * @param map 映射函数。
	 * @param disposable 用于添加新 EventEmitter 的 disposable store。
	 */
	export function map<I, O>(event: Event<I>, map: (i: I) => O, disposable?: DisposableStore): Event<O> {
		return snapshot((listener, thisArgs = null, disposables?) => event((i) => listener.call(thisArgs, map(i)), null, disposables), disposable);
	}

	export interface NodeEventEmitter {
		on(event: string | symbol, listener: Function): unknown;
		removeListener(event: string | symbol, listener: Function): unknown;
	}

	/**
	 * 从 Node.js 事件 emitter 创建 {@link Event}。
	 */
	export function fromNodeEventEmitter<T>(emitter: NodeEventEmitter, eventName: string, map: (...args: any[]) => T = (id) => id): Event<T> {
		const fn = (...args: any[]) => result.fire(map(...args));
		const onFirstListenerAdd = () => emitter.on(eventName, fn);
		const onLastListenerRemove = () => emitter.removeListener(eventName, fn);
		const result = new Emitter<T>({ onWillAddFirstListener: onFirstListenerAdd, onDidRemoveLastListener: onLastListenerRemove });

		return result.event;
	}
}

export class EventProfiling {
	static readonly all = new Set<EventProfiling>();

	private static _idPool = 0;

	readonly name: string;
	public listenerCount: number = 0;
	public invocationCount = 0;
	public elapsedOverall = 0;
	public durations: number[] = [];

	private _stopWatch?: StopWatch;

	constructor(name: string) {
		this.name = `${name}_${EventProfiling._idPool++}`;
		EventProfiling.all.add(this);
	}

	start(listenerCount: number): void {
		this._stopWatch = new StopWatch();
		this.listenerCount = listenerCount;
	}

	stop(): void {
		if (this._stopWatch) {
			const elapsed = this._stopWatch.elapsed();
			this.durations.push(elapsed);
			this.elapsedOverall += elapsed;
			this.invocationCount += 1;
			this._stopWatch = undefined;
		}
	}
}

let _globalLeakWarningThreshold = -1;
export function setGlobalLeakWarningThreshold(n: number): IDisposable {
	const oldValue = _globalLeakWarningThreshold;
	_globalLeakWarningThreshold = n;
	return {
		dispose() {
			_globalLeakWarningThreshold = oldValue;
		},
	};
}

class LeakageMonitor {
	private _stacks: Map<string, number> | undefined;
	private _warnCountdown: number = 0;

	constructor(
		readonly threshold: number,
		readonly name: string = Math.random().toString(18).slice(2, 5),
	) {}

	dispose(): void {
		this._stacks?.clear();
	}

	check(stack: Stacktrace, listenerCount: number): undefined | (() => void) {
		const threshold = this.threshold;
		if (threshold <= 0 || listenerCount < threshold) {
			return undefined;
		}

		if (!this._stacks) {
			this._stacks = new Map();
		}
		const count = this._stacks.get(stack.value) || 0;
		this._stacks.set(stack.value, count + 1);
		this._warnCountdown -= 1;

		if (this._warnCountdown <= 0) {
			// 首次超出阈值时警告，之后每当再次超出 50% 时再次警告
			this._warnCountdown = threshold * 0.5;

			// 找出最频繁的监听器并打印警告
			let topStack: string | undefined;
			let topCount: number = 0;
			for (const [stack, count] of this._stacks) {
				if (!topStack || topCount < count) {
					topStack = stack;
					topCount = count;
				}
			}

			console.warn(`[${this.name}] 检测到潜在的监听器泄漏，当前已有 ${listenerCount} 个监听器。最频繁的监听器（${topCount}次）：`);
			console.warn(topStack!);
		}

		return () => {
			const count = this._stacks!.get(stack.value) || 0;
			this._stacks!.set(stack.value, count - 1);
		};
	}
}

class Stacktrace {
	static create() {
		return new Stacktrace(new Error().stack!);
	}

	private constructor(readonly value: string) {}

	print() {
		console.warn(this.value.split('\n').slice(2).join('\n'));
	}
}

export interface EventDeliveryQueue {
	_isEventDeliveryQueue: true;
}

export interface EmitterOptions {
	/**
	 * 在第一个监听器添加*之前*调用的可选函数
	 */
	onWillAddFirstListener?: Function;
	/**
	 * 在第一个监听器添加*之后*调用的可选函数
	 */
	onDidAddFirstListener?: Function;
	/**
	 * 在监听器添加后调用的可选函数
	 */
	onDidAddListener?: Function;
	/**
	 * 在最后一个监听器移除*之后*调用的可选函数
	 */
	onDidRemoveLastListener?: Function;
	/**
	 * 在监听器移除*之前*调用的可选函数
	 */
	onWillRemoveListener?: Function;
	/**
	 * 当监听器抛出错误时调用的可选函数，默认为 {@link onUnexpectedError}
	 */
	onListenerError?: (e: any) => void;
	/**
	 * 触发泄漏警告前允许的最大监听器数量，默认使用全局配置值。
	 *
	 * @see setGlobalLeakWarningThreshold
	 */
	leakWarningThreshold?: number;
	/**
	 * 传入一个分发队列，用于确保多个 emitter 之间按顺序分发事件。
	 */
	deliveryQueue?: EventDeliveryQueue;

	/** 仅在开发阶段启用 */
	_profName?: string;
}

export interface EventDeliveryQueue {
	_isEventDeliveryQueue: true;
}

export const createEventDeliveryQueue = (): EventDeliveryQueue => new EventDeliveryQueuePrivate();

class EventDeliveryQueuePrivate implements EventDeliveryQueue {
	declare _isEventDeliveryQueue: true;

	/**
	 * 当前监听器列表中的索引。
	 */
	public i = -1;

	/**
	 * 监听器列表中最后一个需要分发的索引。
	 */
	public end = 0;

	/**
	 * 当前正在分发的 Emitter，Emitter._listeners 始终是数组。
	 */
	public current?: Emitter<any>;
	/**
	 * 当前正在分发的值，当 `current` 存在时定义。
	 */
	public value?: unknown;

	public enqueue<T>(emitter: Emitter<T>, value: T, end: number) {
		this.i = 0;
		this.end = end;
		this.current = emitter;
		this.value = value;
	}

	public reset() {
		this.i = this.end; // force any current emission loop to stop, mainly for during dispose
		this.current = undefined;
		this.value = undefined;
	}
}

let id = 0;
class UniqueContainer<T> {
	stack?: Stacktrace;
	public id = id++;
	constructor(public readonly value: T) {}
}

type ListenerContainer<T> = UniqueContainer<(e: T) => void>;
type ListenerOrListeners<T> = ListenerContainer<T> | (ListenerContainer<T> | undefined)[];

const compactionThreshold = 2;

const forEachListener = <T>(listeners: ListenerOrListeners<T>, fn: (c: ListenerContainer<T>) => void) => {
	if (listeners instanceof UniqueContainer) {
		fn(listeners);
	} else {
		for (let i = 0; i < listeners.length; i++) {
			const l = listeners[i];
			if (l) {
				fn(l);
			}
		}
	}
};

/**
 * Emitter 可用于向外暴露 Event，并从内部触发它。
 * 示例：
    class Document {

        private readonly _onDidChange = new Emitter<(value:string)=>any>();

        public onDidChange = this._onDidChange.event;

        // getter 写法
        // get onDidChange(): Event<(value:string)=>any> {
        // 	return this._onDidChange.event;
        // }

        private _doIt() {
            //...
            this._onDidChange.fire(value);
        }
    }
 */
export class Emitter<T> {
	private readonly _options?: EmitterOptions;
	private readonly _leakageMon?: LeakageMonitor;
	private readonly _perfMon?: EventProfiling;
	private _disposed?: true;
	private _event?: Event<T>;

	/**
	 * 单个监听器或监听器列表。单个监听器是 event emitter 中最常见的情况（#185789），
	 * 因此对该特殊情况进行了优化，避免将其包装在数组中（与 Node.js 本身类似）。
	 *
	 * 监听器列表不会因为移除监听器而"降级"回普通函数，原因有两点：
	 *
	 *  1. 实现复杂（尤其是与 deliveryQueue 配合时）
	 *  2. 超过 1 个监听器的情况很可能再次出现，在数组和函数之间切换
	 *     可能引入不必要的开销和垃圾回收。
	 *
	 * 监听器数组可以是"稀疏"的，以避免在添加或移除监听器时重新分配数组。
	 * 仅当数组中空槽超过 `1 / compactionThreshold` 比例时，才会进行缩容。
	 */
	protected _listeners?: ListenerOrListeners<T>;

	/**
	 * 若 _listeners 为数组，则此字段必然已定义。
	 * 它不再是真正的队列，而是保存分发"状态"。
	 * 若在 emitter 上调用 `fire()`，会先完成 _deliveryQueue 中剩余的工作。
	 */
	private _deliveryQueue?: EventDeliveryQueuePrivate;
	protected _size = 0;

	constructor(options?: EmitterOptions) {
		this._options = options;
		this._leakageMon = _globalLeakWarningThreshold > 0 || this._options?.leakWarningThreshold ? new LeakageMonitor(this._options?.leakWarningThreshold ?? _globalLeakWarningThreshold) : undefined;
		this._perfMon = this._options?._profName ? new EventProfiling(this._options._profName) : undefined;
		this._deliveryQueue = this._options?.deliveryQueue as EventDeliveryQueuePrivate | undefined;
	}

	dispose() {
		if (!this._disposed) {
			this._disposed = true;

		// 销毁 emitter 时存在监听器是不好的，而监听器通过其 disposable 中嵌入的引用
		// 持有 emitter 的存活则更糟。因此我们遍历所有剩余监听器并清除它们的订阅/disposable。
		// 遍历和记录剩余监听器的操作在下一个 tick 中完成，因为以下编程模式非常常见：
		//
		// const someModel = this._disposables.add(new ModelObject()); // (1) 创建并注册 model
		// this._disposables.add(someModel.onDidChange(() => { ... }); // (2) 订阅并注册 model-event 监听器
		// ...后续...
		// this._disposables.dispose(); // 先销毁 (1) 再销毁 (2)：在 (1) 之后不警告，等"整体销毁"完成后再警告

			if (this._deliveryQueue?.current === this) {
				this._deliveryQueue.reset();
			}
			if (this._listeners) {
				if (_enableDisposeWithListenerWarning) {
					const listeners = this._listeners;
					queueMicrotask(() => {
						forEachListener(listeners, (l) => l.stack?.print());
					});
				}

				this._listeners = undefined;
				this._size = 0;
			}
			this._options?.onDidRemoveLastListener?.();
			this._leakageMon?.dispose();
		}
	}

	/**
	 * 供外部订阅此 Emitter 事件的公共接口
	 */
	get event(): Event<T> {
		this._event ??= (callback: (e: T) => any, thisArgs?: any, disposables?: IDisposable[] | DisposableStore) => {
			if (this._leakageMon && this._size > this._leakageMon.threshold * 3) {
				console.warn(`[${this._leakageMon.name}] 监听器数量严重超出阈值，拒绝接受新监听器`);
				return Disposable.None;
			}

			if (this._disposed) {
				// 待处理：是否应在向已销毁的 emitter 添加监听器时发出警告？这种情况经常发生
				return Disposable.None;
			}

			if (thisArgs) {
				callback = callback.bind(thisArgs);
			}

			const contained = new UniqueContainer(callback);

			let removeMonitor: Function | undefined;
			let stack: Stacktrace | undefined;
			if (this._leakageMon && this._size >= Math.ceil(this._leakageMon.threshold * 0.2)) {
				// 检查并记录此 emitter 的潜在泄漏
				contained.stack = Stacktrace.create();
				removeMonitor = this._leakageMon.check(contained.stack, this._size + 1);
			}

			if (_enableDisposeWithListenerWarning) {
				contained.stack = stack ?? Stacktrace.create();
			}

			if (!this._listeners) {
				this._options?.onWillAddFirstListener?.(this);
				this._listeners = contained;
				this._options?.onDidAddFirstListener?.(this);
			} else if (this._listeners instanceof UniqueContainer) {
				this._deliveryQueue ??= new EventDeliveryQueuePrivate();
				this._listeners = [this._listeners, contained];
			} else {
				this._listeners.push(contained);
			}

			this._size++;

			const result = toDisposable(() => {
				removeMonitor?.();
				this._removeListener(contained);
			});
			if (disposables instanceof DisposableStore) {
				disposables.add(result);
			} else if (Array.isArray(disposables)) {
				disposables.push(result);
			}

			return result;
		};

		return this._event;
	}

	private _removeListener(listener: ListenerContainer<T>) {
		this._options?.onWillRemoveListener?.(this);

		if (!this._listeners) {
			return; // 若监听器已被销毁，这是正常情况
		}

		if (this._size === 1) {
			this._listeners = undefined;
			this._options?.onDidRemoveLastListener?.(this);
			this._size = 0;
			return;
		}

		// size > 1 时，监听器必须是列表：
		const listeners = this._listeners as (ListenerContainer<T> | undefined)[];

		const index = listeners.indexOf(listener);
		if (index === -1) {
			console.log('已销毁?', this._disposed);
			console.log('大小?', this._size);
			console.log('数组?', JSON.stringify(this._listeners));
			throw new Error('尝试销毁未知监听器');
		}

		this._size--;
		listeners[index] = undefined;

		const adjustDeliveryQueue = this._deliveryQueue!.current === this;
		if (this._size * compactionThreshold <= listeners.length) {
			let n = 0;
			for (let i = 0; i < listeners.length; i++) {
				if (listeners[i]) {
					listeners[n++] = listeners[i];
				} else if (adjustDeliveryQueue) {
					this._deliveryQueue!.end--;
					if (n < this._deliveryQueue!.i) {
						this._deliveryQueue!.i--;
					}
				}
			}
			listeners.length = n;
		}
	}

	private _deliver(listener: undefined | UniqueContainer<(value: T) => void>, value: T) {
		if (!listener) {
			return;
		}

		const errorHandler = this._options?.onListenerError || onUnexpectedError;

		try {
			listener.value(value);
		} catch (e) {
			errorHandler(e);
		}
	}

	/** 分发队列中的项目，假定队列已就绪。 */
	private _deliverQueue(dq: EventDeliveryQueuePrivate) {
		const listeners = dq.current!._listeners! as (ListenerContainer<T> | undefined)[];
		while (dq.i < dq.end) {
			// 重要：dq.i 在调用 deliver() 之前先递增，因为 deliver() 可能重入 deliverQueue()
			this._deliver(listeners[dq.i++], dq.value as T);
		}
		dq.reset();
	}

	/**
	 * 用于向订阅者触发事件（内部使用）
	 */
	fire(event: T): void {
		if (this._deliveryQueue?.current) {
			this._deliverQueue(this._deliveryQueue);
			this._perfMon?.stop(); // last fire() will have starting perfmon, stop it before starting the next dispatch
		}

		this._perfMon?.start(this._size);

		if (!this._listeners) {
			// 无操作
		} else if (this._listeners instanceof UniqueContainer) {
			this._deliver(this._listeners, event);
		} else {
			const dq = this._deliveryQueue!;
			dq.enqueue(this, event, this._listeners.length);
			this._deliverQueue(dq);
		}

		this._perfMon?.stop();
	}

	hasListeners(): boolean {
		return this._size > 0;
	}
}

/**
 * 将多个事件合并为单个事件的事件多路复用器。
 *
 * @example 监听所有 `Thing` 的 `onData` 事件，动态增删 `Thing`。
 *
 * ```typescript
 * const anythingDataMultiplexer = new EventMultiplexer<{ data: string }>();
 *
 * const thingListeners = DisposableMap<Thing, IDisposable>();
 *
 * thingService.onDidAddThing(thing => {
 *   thingListeners.set(thing, anythingDataMultiplexer.add(thing.onData);
 * });
 * thingService.onDidRemoveThing(thing => {
 *   thingListeners.deleteAndDispose(thing);
 * });
 *
 * anythingDataMultiplexer.event(e => {
 *   console.log('某个 thing 触发了数据事件 ' + e.data)
 * });
 * ```
 */
export class EventMultiplexer<T> implements IDisposable {
	private readonly emitter: Emitter<T>;
	private hasListeners = false;
	private events: { event: Event<T>; listener: IDisposable | null }[] = [];

	constructor() {
		this.emitter = new Emitter<T>({
			onWillAddFirstListener: () => this.onFirstListenerAdd(),
			onDidRemoveLastListener: () => this.onLastListenerRemove(),
		});
	}

	get event(): Event<T> {
		return this.emitter.event;
	}

	add(event: Event<T>): IDisposable {
		const e = { event: event, listener: null };
		this.events.push(e);

		if (this.hasListeners) {
			this.hook(e);
		}

		const dispose = () => {
			if (this.hasListeners) {
				this.unhook(e);
			}

			const idx = this.events.indexOf(e);
			this.events.splice(idx, 1);
		};

		return toDisposable(onceFun(dispose));
	}

	private onFirstListenerAdd(): void {
		this.hasListeners = true;
		this.events.forEach((e) => this.hook(e));
	}

	private onLastListenerRemove(): void {
		this.hasListeners = false;
		this.events.forEach((e) => this.unhook(e));
	}

	private hook(e: { event: Event<T>; listener: IDisposable | null }): void {
		e.listener = e.event((r) => this.emitter.fire(r));
	}

	private unhook(e: { event: Event<T>; listener: IDisposable | null }): void {
		if (e.listener) {
			e.listener.dispose();
		}
		e.listener = null;
	}

	dispose(): void {
		this.emitter.dispose();
	}
}

/**
 * A Relay is an event forwarder which functions as a replugabble event pipe.
 * Once created, you can connect an input event to it and it will simply forward
 * events from that input event through its own `event` property. The `input`
 * can be changed at any point in time.
 */
export class Relay<T> implements IDisposable {
	private listening = false;
	private inputEvent: Event<T> = Event.None;
	private inputEventListener: IDisposable = Disposable.None;

	private readonly emitter = new Emitter<T>({
		onDidAddFirstListener: () => {
			this.listening = true;
			this.inputEventListener = this.inputEvent(this.emitter.fire, this.emitter);
		},
		onDidRemoveLastListener: () => {
			this.listening = false;
			this.inputEventListener.dispose();
		},
	});

	readonly event: Event<T> = this.emitter.event;

	set input(event: Event<T>) {
		this.inputEvent = event;

		if (this.listening) {
			this.inputEventListener.dispose();
			this.inputEventListener = event(this.emitter.fire, this.emitter);
		}
	}

	dispose() {
		this.inputEventListener.dispose();
		this.emitter.dispose();
	}
}

export class PauseableEmitter<T> extends Emitter<T> {
	private _isPaused = 0;
	protected _eventQueue = new LinkedList<T>();
	private _mergeFn?: (input: T[]) => T;

	public get isPaused(): boolean {
		return this._isPaused !== 0;
	}

	constructor(options?: EmitterOptions & { merge?: (input: T[]) => T }) {
		super(options);
		this._mergeFn = options?.merge;
	}

	pause(): void {
		this._isPaused++;
	}

	resume(): void {
		if (this._isPaused !== 0 && --this._isPaused === 0) {
			if (this._mergeFn) {
				// use the merge function to create a single composite
				// event. make a copy in case firing pauses this emitter
				if (this._eventQueue.size > 0) {
					const events = Array.from(this._eventQueue);
					this._eventQueue.clear();
					super.fire(this._mergeFn(events));
				}
			} else {
				// no merging, fire each event individually and test
				// that this emitter isn't paused halfway through
				while (!this._isPaused && this._eventQueue.size !== 0) {
					super.fire(this._eventQueue.shift()!);
				}
			}
		}
	}

	override fire(event: T): void {
		if (this._size) {
			if (this._isPaused !== 0) {
				this._eventQueue.push(event);
			} else {
				super.fire(event);
			}
		}
	}
}
