import { once } from './functional.js';
import { Iterable } from './iterator.js';

export interface IDisposableTracker {
	/**
	 * 在 disposable 构造时调用。
	 */
	trackDisposable(disposable: IDisposable): void;

	/**
	 * 当一个 disposable 被注册为另一个 disposable 的子项时调用（如 {@link DisposableStore}）。
	 * 若 parent 为 `null`，则表示从其原来的父项中移除。
	 */
	setParent(child: IDisposable, parent: IDisposable | null): void;

	/**
	 * 在 disposable 被销毁后调用。
	 */
	markAsDisposed(disposable: IDisposable): void;

	/**
	 * 标记指定对象为单例，无需销毁。
	 */
	markAsSingleton(disposable: IDisposable): void;
}

/**
 * 启用潜在泄漏 disposable 的日志记录。
 *
 * 若一个 disposable 既未被销毁，也未作为另一个 disposable 的子项注册，则视为泄漏。
 * 此追踪方式较为简单，仅适用于继承自 Disposable 或使用 DisposableStore 的类，因此存在较多误报。
 */
let TRACK_DISPOSABLES = false;
TRACK_DISPOSABLES = Boolean("FALSE");

let disposableTracker: IDisposableTracker | null = null;

if (TRACK_DISPOSABLES) {
	const __is_disposable_tracked__ = '__is_disposable_tracked__';
	setDisposableTracker(
		new (class implements IDisposableTracker {
			trackDisposable(x: IDisposable): void {
				const stack = new Error('潜在泄漏的 disposable').stack!;
				setTimeout(() => {
					if (!(x as any)[__is_disposable_tracked__]) {
						console.log(stack);
					}
				}, 3000);
			}

			setParent(child: IDisposable, _parent: IDisposable | null): void {
				if (child && child !== Disposable.None) {
					try {
						(child as any)[__is_disposable_tracked__] = true;
					} catch {
						// noop
					}
				}
			}

			markAsDisposed(disposable: IDisposable): void {
				if (disposable && disposable !== Disposable.None) {
					try {
						(disposable as any)[__is_disposable_tracked__] = true;
					} catch {
						// noop
					}
				}
			}
			markAsSingleton(_disposable: IDisposable): void {}
		})(),
	);
}

export function setDisposableTracker(tracker: IDisposableTracker | null): void {
	disposableTracker = tracker;
}

export function trackDisposable<T extends IDisposable>(x: T): T {
	disposableTracker?.trackDisposable(x);
	return x;
}

export function markAsDisposed(disposable: IDisposable): void {
	disposableTracker?.markAsDisposed(disposable);
}

export interface IDisposable {
	dispose(): void;
}

export function dispose<T extends IDisposable>(arg: T | Iterable<T> | undefined): any {
	if (Iterable.is(arg)) {
		const erros: any[] = [];

		for (const item of arg) {
			if (item) {
				try {
					item.dispose();
				} catch (e) {
					erros.push(e);
				}
			}
		}

		if (erros.length === 1) {
			throw erros[0];
		} else if (erros.length > 1) {
			throw new AggregateError(erros);
		}

		return Array.isArray(arg) ? [] : undefined;
	} else if (arg) {
		arg.dispose();
		return arg;
	}

	return undefined;
}

function setParentOfDisposable(child: IDisposable, parent: IDisposable | null): void {
	disposableTracker?.setParent(child, parent);
}

function setParentOfDisposables(children: IDisposable[], parent: IDisposable | null): void {
	if (!disposableTracker) {
		return;
	}
	for (const child of children) {
		disposableTracker.setParent(child, parent);
	}
}

export class DisposableStore implements IDisposable {
	static DISABLE_DISPOSED_WARNING = false;

	private readonly _toDispose = new Set<IDisposable>();
	private _isDisposed = false;

	dispose(): void {
		if (this._isDisposed) {
			return;
		}

		markAsDisposed(this);
		this._isDisposed = true;
		this.clear();
	}

	public get isDisposed(): boolean {
		return this._isDisposed;
	}

	clear(): void {
		if (this._toDispose.size === 0) {
			return;
		}

		try {
			dispose(this._toDispose);
		} finally {
			this._toDispose.clear();
		}
	}

	add<T extends IDisposable>(t: T): T {
		if ((t as unknown as DisposableStore) === this) {
			throw new Error('不能将 disposable 注册到自身！');
		}

		setParentOfDisposable(t, this);
		if (this._isDisposed) {
			if (!DisposableStore.DISABLE_DISPOSED_WARNING) {
				console.warn(new Error('尝试向已销毁的 DisposableStore 添加 disposable，该对象将发生泄漏！').stack);
			}
		} else {
			this._toDispose.add(t);
		}

		return t;
	}
}

/**
 * 将多个 disposable 合并为单个 {@link IDisposable}。
 */
export function combinedDisposable(...disposables: IDisposable[]): IDisposable {
	const parent = toDisposable(() => dispose(disposables));
	setParentOfDisposables(disposables, parent);
	return parent;
}

export function toDisposable(fn: () => void): IDisposable {
	return { dispose: once(fn) };
}

export abstract class Disposable implements IDisposable {
	static readonly None = Object.freeze<IDisposable>({ dispose() {} });

	protected readonly _store = new DisposableStore();

	constructor() {
		trackDisposable(this);
		setParentOfDisposables([this._store], this);
	}

	dispose(): void {
		markAsDisposed(this);

		this._store.dispose();
	}

	/**
	 * 将 `o` 添加到此对象管理的 disposable 集合中。
	 */
	protected _register<T extends IDisposable>(o: T): T {
		if ((o as unknown as Disposable) === this) {
			throw new Error('不能将 disposable 注册到自身！');
		}
		return this._store.add(o);
	}
}
