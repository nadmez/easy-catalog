import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ImagePlus, Save, X } from "lucide-react";
import {
  AdminFeedbackHost,
  useAdminFeedback,
} from "@/components/admin/AdminFeedback";
import { resolveAssetUrl } from "@/utils/image-url";

function validateImageValue(rawValue) {
  const trimmed = typeof rawValue === "string" ? rawValue.trim() : "";
  if (!trimmed) {
    return {
      ok: false,
      error: "Lütfen bir görsel URL'si veya göreli dosya yolu girin.",
    };
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, error: "Geçerli bir görsel bağlantısı girin." };
    }
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.hostname
    ) {
      return {
        ok: false,
        error: "Yalnızca http veya https bağlantıları desteklenir.",
      };
    }
    return { ok: true, value: trimmed };
  }

  if (trimmed.includes("..") || trimmed.includes("\\")) {
    return { ok: false, error: "Geçersiz görsel yolu." };
  }

  return { ok: true, value: trimmed };
}

export default function AdminImageModal({
  open,
  mode = "add",
  initialImage = null,
  onClose,
  onSaved,
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const { showToast } = useAdminFeedback();

  useEffect(() => {
    if (!open) {
      setValue("");
      setError("");
      return;
    }
    setValue(mode === "edit" && initialImage ? initialImage.trim() : "");
    setError("");
  }, [open, mode, initialImage]);

  function handleSave(event) {
    event?.preventDefault?.();
    const result = validateImageValue(value);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    showToast("Görsel başarıyla kaydedildi.");
    onSaved?.(result.value);
  }

  const trimmed = value.trim();
  const previewValidation = trimmed ? validateImageValue(trimmed) : null;
  const previewSrc = previewValidation?.ok
    ? resolveAssetUrl(previewValidation.value)
    : "";

  return (
    <>
      <Dialog.Root
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) onClose?.();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-stone-950/60" />
          <Dialog.Content
            data-testid="admin-image-modal"
            aria-describedby={undefined}
            className="admin-pointer fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[min(100%-2rem,36rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg bg-white shadow-xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-6 py-4">
              <Dialog.Title className="text-lg font-semibold text-stone-900">
                {mode === "edit" ? "Görseli düzenle" : "Görsel ekle"}
              </Dialog.Title>
              <button
                type="button"
                aria-label="Kapat"
                onClick={() => onClose?.()}
                className="rounded-md p-2 text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error ? (
              <div
                role="alert"
                className="mx-6 mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
              >
                {error}
              </div>
            ) : null}

            <form onSubmit={handleSave} className="flex flex-col gap-5 p-6">
              <div
                data-testid="admin-image-preview-pane"
                className="flex min-h-[14rem] items-center justify-center rounded-lg border border-stone-200 bg-stone-100 p-4"
              >
                {previewSrc ? (
                  <img
                    data-testid="admin-image-preview"
                    src={previewSrc}
                    alt="Görsel önizleme"
                    className="block h-auto max-h-[18rem] w-auto max-w-full rounded-md object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 px-4 text-center text-sm text-stone-500">
                    <ImagePlus className="h-8 w-8 text-stone-400" />
                    <p>
                      Harici bir görsel bağlantısı (https://...) veya mevcut bir
                      göreli yol (ör. urun-adi/main.webp) girin.
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-stone-900">
                  Görsel URL&apos;si veya göreli yol
                  <input
                    data-testid="admin-image-url-input"
                    type="text"
                    value={value}
                    onChange={(event) => {
                      setValue(event.target.value);
                      if (error) setError("");
                    }}
                    placeholder="https://ornek.com/gorsel.webp veya urun-adi/main.webp"
                    className="mt-1.5 block w-full rounded-md border border-stone-300 px-3 py-2 text-sm font-normal"
                  />
                </label>
                <p className="text-xs text-stone-500">
                  <code>public/assets/</code> altındaki yollar göreli olarak
                  yazılabilir (ör. <code>avize/main.webp</code>).
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-stone-200 pt-4">
                <button
                  type="button"
                  onClick={() => onClose?.()}
                  className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  data-testid="admin-image-save"
                  className="inline-flex items-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800"
                >
                  <Save className="h-4 w-4" />
                  Kaydet
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <AdminFeedbackHost />
    </>
  );
}
