import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { CheckCircle2, Loader2, X } from "lucide-react";

const TOAST_DURATION_MS = 3000;
const BLOCKED_KEYS = new Set(["Escape", "Enter", " ", "Tab"]);

let nextHostId = 0;
let nextToastId = 0;
let storeEpoch = 0;
let layoutMountCount = 0;
let toastTimer = null;
let keydownListening = false;

const listeners = new Set();
const mountedHostIds = new Set();

let snapshot = {
  busyCount: 0,
  toast: null,
  primaryHostId: null,
};

function emitChange() {
  for (const listener of Array.from(listeners)) {
    listener();
  }
}

function subscribe(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return snapshot;
}

function handleCaptureKeyDown(event) {
  if (!BLOCKED_KEYS.has(event.key)) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
}

function syncKeydownListener() {
  const shouldListen =
    snapshot.busyCount > 0 &&
    layoutMountCount > 0 &&
    typeof window !== "undefined" &&
    typeof document !== "undefined";

  if (shouldListen && !keydownListening) {
    window.addEventListener("keydown", handleCaptureKeyDown, true);
    document.addEventListener("keydown", handleCaptureKeyDown, true);
    keydownListening = true;
  } else if (!shouldListen && keydownListening) {
    window.removeEventListener("keydown", handleCaptureKeyDown, true);
    document.removeEventListener("keydown", handleCaptureKeyDown, true);
    keydownListening = false;
  }
}

function clearToastTimer() {
  if (toastTimer !== null) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
}

function resetStore() {
  storeEpoch += 1;
  clearToastTimer();
  const hadActiveState =
    snapshot.busyCount !== 0 ||
    snapshot.toast !== null ||
    snapshot.primaryHostId !== null;
  if (hadActiveState) {
    snapshot = {
      busyCount: 0,
      toast: null,
      primaryHostId: null,
    };
  }
  syncKeydownListener();
  if (hadActiveState) {
    emitChange();
  }
}

function getFirstMountedHostId() {
  const first = mountedHostIds.values().next();
  return first.done ? null : first.value;
}

function showToast(message, options = {}) {
  if (!message) {
    return;
  }
  clearToastTimer();
  const id = ++nextToastId;
  const epoch = storeEpoch;
  const toastTestId = options?.toastTestId ?? options?.testId ?? null;
  snapshot = {
    ...snapshot,
    toast: {
      id,
      message: String(message),
      toastTestId,
    },
  };
  toastTimer = setTimeout(() => {
    toastTimer = null;
    if (storeEpoch !== epoch || snapshot.toast?.id !== id) {
      return;
    }
    snapshot = {
      ...snapshot,
      toast: null,
    };
    emitChange();
  }, TOAST_DURATION_MS);
  emitChange();
}

function dismissToast() {
  clearToastTimer();
  if (snapshot.toast !== null) {
    snapshot = {
      ...snapshot,
      toast: null,
    };
    emitChange();
  }
}

async function runWithFeedback(task, options = {}) {
  const epoch = storeEpoch;
  snapshot = {
    ...snapshot,
    busyCount: snapshot.busyCount + 1,
  };
  syncKeydownListener();
  emitChange();

  try {
    const result = await task();
    if (storeEpoch === epoch) {
      snapshot = {
        ...snapshot,
        busyCount: Math.max(0, snapshot.busyCount - 1),
      };
      syncKeydownListener();
      if (options?.toastMessage) {
        showToast(options.toastMessage, {
          toastTestId: options.toastTestId ?? options.testId ?? null,
        });
      } else {
        emitChange();
      }
    }
    return result;
  } catch (error) {
    if (storeEpoch === epoch) {
      snapshot = {
        ...snapshot,
        busyCount: Math.max(0, snapshot.busyCount - 1),
      };
      syncKeydownListener();
      emitChange();
    }
    throw error;
  }
}

function allocateHostId() {
  nextHostId += 1;
  return nextHostId;
}

function useRegisterInstance(hostId = null) {
  useLayoutEffect(() => {
    layoutMountCount += 1;
    if (hostId !== null) {
      mountedHostIds.add(hostId);
      if (
        snapshot.primaryHostId === null ||
        !mountedHostIds.has(snapshot.primaryHostId)
      ) {
        snapshot = {
          ...snapshot,
          primaryHostId: hostId,
        };
        emitChange();
      }
    }
    syncKeydownListener();

    return () => {
      layoutMountCount = Math.max(0, layoutMountCount - 1);
      if (hostId !== null) {
        mountedHostIds.delete(hostId);
        if (snapshot.primaryHostId === hostId) {
          snapshot = {
            ...snapshot,
            primaryHostId: getFirstMountedHostId(),
          };
          emitChange();
        }
      }
      syncKeydownListener();
    };
  }, [hostId]);

  useEffect(() => {
    return () => {
      if (layoutMountCount === 0) {
        resetStore();
      }
    };
  }, []);
}

function absorbEvent(event) {
  event.preventDefault();
  event.stopPropagation();
}

export function AdminFeedbackHost() {
  const [hostId] = useState(allocateHostId);
  useRegisterInstance(hostId);
  const { busyCount, toast, primaryHostId } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getSnapshot
  );

  if (primaryHostId !== hostId) {
    return null;
  }

  const isBusy = busyCount > 0;
  if (!isBusy && !toast) {
    return null;
  }

  return (
    <>
      {isBusy ? (
        <div
          data-testid="admin-save-overlay"
          onClick={absorbEvent}
          onMouseDown={absorbEvent}
          onPointerDown={absorbEvent}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-stone-950/25"
        >
          <div
            data-testid="admin-save-spinner"
            role="status"
            aria-label="İşlem yapılıyor"
            className="flex items-center justify-center rounded-full bg-white/90 p-3 text-stone-900 shadow-md"
          >
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          </div>
        </div>
      ) : null}
      {toast ? (
        <div
          data-testid="admin-toast"
          role="status"
          aria-live="polite"
          className="admin-pointer fixed right-4 bottom-4 z-[110] flex items-center gap-3 rounded-md bg-stone-900 px-4 py-3 text-sm font-medium text-white shadow-lg"
        >
          <CheckCircle2
            className="h-4 w-4 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <span data-testid={toast.toastTestId || undefined}>
            {toast.message}
          </span>
          <button
            type="button"
            data-testid="admin-toast-close"
            aria-label="Bildirimi kapat"
            onClick={dismissToast}
            className="ml-1 inline-flex items-center justify-center rounded p-1 text-stone-300 hover:bg-stone-800 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </>
  );
}

export function useAdminFeedback() {
  useRegisterInstance(null);
  const { busyCount } = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getSnapshot
  );
  const isBusy = busyCount > 0;

  return useMemo(
    () => ({
      isBusy,
      runWithFeedback,
      showToast,
      dismissToast,
    }),
    [isBusy]
  );
}
