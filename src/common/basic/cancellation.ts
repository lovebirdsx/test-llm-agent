import { Emitter, Event } from './event.js';
import { type IDisposable } from './lifecycle.js';

export interface CancellationToken {
	/**
	 * 标识是否已请求取消的标志。
	 */
	readonly isCancellationRequested: boolean;

	/**
	 * 当取消被请求时触发的事件。该事件只会触发一次，因为取消只能发生一次。
	 * 在取消之后注册的监听器也会被调用（在下一个事件循环中），但同样只调用一次。
	 *
	 * @event
	 */
	readonly onCancellationRequested: (listener: (e: any) => any, thisArgs?: any, disposables?: IDisposable[]) => IDisposable;
}

const shortcutEvent: Event<any> = Object.freeze(function (callback, context?): IDisposable {
	const handle = setTimeout(callback.bind(context), 0);
	return {
		dispose() {
			clearTimeout(handle);
		},
	};
});

export namespace CancellationToken {
	export function isCancellationToken(thing: unknown): thing is CancellationToken {
		if (thing === CancellationToken.None || thing === CancellationToken.Cancelled) {
			return true;
		}
		if (thing instanceof MutableToken) {
			return true;
		}
		if (!thing || typeof thing !== 'object') {
			return false;
		}
		return typeof (thing as CancellationToken).isCancellationRequested === 'boolean' && typeof (thing as CancellationToken).onCancellationRequested === 'function';
	}

	export const None = Object.freeze<CancellationToken>({
		isCancellationRequested: false,
		onCancellationRequested: Event.None,
	});

	export const Cancelled = Object.freeze<CancellationToken>({
		isCancellationRequested: true,
		onCancellationRequested: shortcutEvent,
	});
}

class MutableToken implements CancellationToken {
	private _isCancelled: boolean = false;
	private _emitter: Emitter<any> | null = null;

	public cancel() {
		if (!this._isCancelled) {
			this._isCancelled = true;
			if (this._emitter) {
				this._emitter.fire(undefined);
				this.dispose();
			}
		}
	}

	get isCancellationRequested(): boolean {
		return this._isCancelled;
	}

	get onCancellationRequested(): Event<any> {
		if (this._isCancelled) {
			return shortcutEvent;
		}
		if (!this._emitter) {
			this._emitter = new Emitter<any>();
		}
		return this._emitter.event;
	}

	public dispose(): void {
		if (this._emitter) {
			this._emitter.dispose();
			this._emitter = null;
		}
	}
}

export class CancellationTokenSource {
	private _token?: CancellationToken = undefined;
	private _parentListener?: IDisposable = undefined;

	constructor(parent?: CancellationToken) {
		this._parentListener = parent && parent.onCancellationRequested(this.cancel, this);
	}

	get token(): CancellationToken {
		if (!this._token) {
			// 延迟创建，仅在真正需要时才初始化
			this._token = new MutableToken();
		}
		return this._token;
	}

	cancel(): void {
		if (!this._token) {
			// 取消发生在有人请求 token 之前，直接返回已取消的默认 token 以节省对象
			this._token = CancellationToken.Cancelled;
		} else if (this._token instanceof MutableToken) {
			// 执行实际取消
			this._token.cancel();
		}
	}

	dispose(cancel: boolean = false): void {
		if (cancel) {
			this.cancel();
		}
		this._parentListener?.dispose();
		if (!this._token) {
			// 若之前没有 token，则初始化为空 token
			this._token = CancellationToken.None;
		} else if (this._token instanceof MutableToken) {
			// 执行实际销毁
			this._token.dispose();
		}
	}
}
