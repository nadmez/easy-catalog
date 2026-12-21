import { useEffect, useRef, useState } from "react";
import * as Collapsible from "@radix-ui/react-collapsible";
import {
  BetweenHorizontalStart,
  Bold,
  ChevronDown,
  Eye,
  Heading2,
  ImagePlus,
  List,
  ListPlus,
  Pencil,
  Pilcrow,
  Save,
  TagPlus,
  Trash2,
} from "lucide-react";
import { adminFetch } from "@/admin/api";
import {
  ADMIN_PRODUCTS_PATH,
  adminAttributePath,
  adminProductPath,
} from "@/api/endpoints.js";
import {
  AdminFeedbackHost,
  useAdminFeedback,
} from "@/components/admin/AdminFeedback";
import AdminImageModal from "@/components/admin/AdminImageModal";
import CategoryCheckboxList from "@/components/admin/CategoryCheckboxList";
import { generateVariantRows } from "@/admin/variants";
import { toKebabSlug } from "@/utils/slugify";
import { resolveAssetUrl } from "@/utils/image-url";

function toVariantPayload(variant) {
  return {
    ...(variant.id ? { id: variant.id } : {}),
    sku: variant.sku,
    price: Number(variant.price),
    ...(variant.regularPrice !== "" && variant.regularPrice != null
      ? { regularPrice: Number(variant.regularPrice) }
      : {}),
    inStock: variant.inStock === true,
    terms: variant.terms,
    ...(variant.image ? { image: variant.image } : {}),
  };
}

export function productPayloadFromForm(form) {
  const attributes = {};
  for (const selection of form.selections) {
    if (selection.termSlugs.length > 0) {
      attributes[selection.slug] = selection.termSlugs;
    }
  }
  const specs = {};
  for (const row of form.specs) {
    if (row.key.trim()) specs[row.key.trim()] = row.value;
  }
  return {
    name: form.name,
    slug: form.slug || toKebabSlug(form.name),
    sku: form.sku,
    categoryIds: form.categoryIds,
    images: form.images,
    highlights: form.highlights.map((item) => item.trim()).filter(Boolean),
    descriptionHtml: form.descriptionHtml,
    specs,
    attributes,
    variants:
      form.mode === "variable" ? form.variants.map(toVariantPayload) : [],
    priceMin: Number(form.price) || 0,
    priceMax: Number(form.price) || 0,
    inStock: form.inStock === true,
  };
}

const descriptionFormatClass =
  "inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 transition-colors hover:bg-stone-200";

function FormSection({
  title,
  defaultOpen = false,
  contentClassName = "space-y-3",
  children,
}) {
  return (
    <Collapsible.Root defaultOpen={defaultOpen} asChild>
      <section className="rounded-md border border-stone-200 bg-white">
        <Collapsible.Trigger className="group flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-stone-900">
          {title}
          <ChevronDown
            aria-hidden="true"
            className="h-4 w-4 shrink-0 transition-transform group-data-[state=open]:rotate-180"
          />
        </Collapsible.Trigger>
        <Collapsible.Content className={`px-4 pb-4 ${contentClassName}`}>
          {children}
        </Collapsible.Content>
      </section>
    </Collapsible.Root>
  );
}

function emptyState() {
  return {
    name: "",
    slug: "",
    sku: "",
    mode: "simple",
    price: "",
    inStock: true,
    categoryIds: [],
    images: [],
    highlights: [""],
    descriptionHtml: "",
    showPreview: false,
    specs: [{ key: "", value: "" }],
    selections: [],
    variants: [],
    bulkPrice: "",
    bulkStock: true,
    newTermAttribute: "",
    newTermName: "",
    newTermSwatch: "",
  };
}

function stateFromProduct(product, attributes) {
  const selections = (attributes || []).map((attribute) => ({
    slug: attribute.slug,
    termSlugs: product.attributes?.[attribute.slug] || [],
  }));
  return {
    ...emptyState(),
    name: product.name || "",
    slug: product.slug || "",
    sku: product.sku || "",
    mode: product.variants?.length ? "variable" : "simple",
    price: product.priceMin ?? "",
    inStock: product.inStock === true,
    categoryIds: product.categoryIds || [],
    images: product.images || [],
    highlights: product.highlights?.length ? product.highlights : [""],
    descriptionHtml: product.descriptionHtml || "",
    specs: Object.keys(product.specs || {}).length
      ? Object.entries(product.specs).map(([key, value]) => ({ key, value }))
      : [{ key: "", value: "" }],
    selections,
    variants: (product.variants || []).map((variant) => ({
      ...variant,
      terms: { ...variant.terms },
    })),
  };
}

export default function AdminProductForm({
  productId,
  catalog,
  invalidate,
  onCreated,
  onSaved,
}) {
  const [currentId, setCurrentId] = useState(productId ?? null);
  const [form, setForm] = useState(() => {
    const initialProduct =
      productId == null
        ? null
        : (catalog?.products || []).find(
            (item) => item.id === Number(productId)
          ) || null;
    return initialProduct
      ? stateFromProduct(initialProduct, catalog?.attributes)
      : {
          ...emptyState(),
          selections: (catalog?.attributes || []).map((attribute) => ({
            slug: attribute.slug,
            termSlugs: [],
          })),
          newTermAttribute: catalog?.attributes?.[0]?.slug || "",
        };
  });
  const [slugTouched, setSlugTouched] = useState(productId != null);
  const [message, setMessage] = useState("");
  const [imageModal, setImageModal] = useState(null);
  const descriptionRef = useRef(null);
  const [initialFormSnapshot] = useState(() => JSON.stringify(form));
  const { runWithFeedback } = useAdminFeedback();
  const isNew = currentId === null;

  useEffect(() => {
    function warnBeforeUnload(event) {
      if (JSON.stringify(form) === initialFormSnapshot) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [form, initialFormSnapshot]);

  const product =
    productId == null
      ? null
      : (catalog?.products || []).find(
          (item) => item.id === Number(productId)
        ) || null;

  function patch(partial) {
    setForm((current) => ({ ...current, ...partial }));
  }

  function wrapDescription(before, after) {
    const textarea = descriptionRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart ?? form.descriptionHtml.length;
    const end = textarea.selectionEnd ?? start;
    const selected = form.descriptionHtml.slice(start, end);
    const next = `${form.descriptionHtml.slice(0, start)}${before}${selected}${after}${form.descriptionHtml.slice(end)}`;
    patch({ descriptionHtml: next });
  }

  function toggleTerm(attributeSlug, termSlug) {
    patch({
      selections: form.selections.map((selection) => {
        if (selection.slug !== attributeSlug) return selection;
        const exists = selection.termSlugs.includes(termSlug);
        return {
          ...selection,
          termSlugs: exists
            ? selection.termSlugs.filter((slug) => slug !== termSlug)
            : [...selection.termSlugs, termSlug],
        };
      }),
    });
  }

  function handleImageSaved(savedPath) {
    const editIndex = imageModal?.mode === "edit" ? imageModal.index : null;
    setForm((current) => ({
      ...current,
      images:
        typeof editIndex === "number"
          ? current.images.map((item, idx) =>
              idx === editIndex ? savedPath : item
            )
          : [...current.images, savedPath],
    }));
    setImageModal(null);
  }

  async function createTerm(event) {
    event.preventDefault();
    const attribute = (catalog.attributes || []).find(
      (item) => item.slug === form.newTermAttribute
    );
    if (!attribute || !form.newTermName.trim()) return;
    const termSlug = toKebabSlug(form.newTermName);
    try {
      await runWithFeedback(
        async () => {
          await adminFetch(adminAttributePath(attribute.slug), {
            method: "PUT",
            body: {
              name: attribute.name,
              slug: attribute.slug,
              terms: [
                ...attribute.terms.map((term) => ({
                  name: term.name,
                  slug: term.slug,
                  previousSlug: term.slug,
                  ...(term.swatch ? { swatch: term.swatch } : {}),
                })),
                {
                  name: form.newTermName,
                  slug: termSlug,
                  ...(form.newTermSwatch ? { swatch: form.newTermSwatch } : {}),
                },
              ],
            },
          });
          await invalidate();
        },
        { toastMessage: "Terim başarıyla eklendi." }
      );
      toggleTerm(attribute.slug, termSlug);
      patch({ newTermName: "", newTermSwatch: "" });
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function saveProduct(event) {
    event.preventDefault();
    const payload = productPayloadFromForm(form);
    try {
      const saved = await runWithFeedback(
        async () => {
          const result = isNew
            ? await adminFetch(ADMIN_PRODUCTS_PATH, {
                method: "POST",
                body: payload,
              })
            : await adminFetch(adminProductPath(currentId), {
                method: "PUT",
                body: payload,
              });
          await invalidate();
          return result;
        },
        {
          toastMessage: "Ürün Başarıyla Kaydedildi",
          toastTestId: "admin-product-toast",
        }
      );
      setMessage("Ürün kaydedildi.");
      onSaved?.();
      if (isNew) {
        const created = saved.products.find(
          (item) => item.slug === payload.slug
        );
        if (created) {
          setCurrentId(created.id);
          onCreated?.(created.id);
        }
      }
    } catch (err) {
      setMessage(err.message);
    }
  }

  if (!catalog) return <p>Yükleniyor…</p>;
  if (productId != null && !product && currentId === productId)
    return <p>Ürün bulunamadı.</p>;

  const productSlug = toKebabSlug(form.slug || form.name);

  return (
    <form
      data-testid="admin-product-form"
      onSubmit={saveProduct}
      className="max-w-5xl space-y-6"
    >
      <FormSection
        title="Temel Bilgiler"
        defaultOpen
        contentClassName="space-y-4"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Ad
            <input
              data-testid="admin-product-name"
              value={form.name}
              onChange={(event) => {
                const name = event.target.value;
                patch({
                  name,
                  slug: slugTouched ? form.slug : toKebabSlug(name),
                });
              }}
              className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 font-normal"
            />
          </label>
          <label className="block text-sm font-medium">
            Kısa ad
            <input
              data-testid="admin-product-slug"
              name="slug"
              autoComplete="off"
              spellCheck={false}
              value={form.slug}
              onChange={(event) => {
                setSlugTouched(true);
                patch({ slug: event.target.value });
              }}
              className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 font-normal"
            />
          </label>
          <label className="block text-sm font-medium">
            Stok kodu
            <input
              name="sku"
              autoComplete="off"
              spellCheck={false}
              value={form.sku}
              onChange={(event) => patch({ sku: event.target.value })}
              className="mt-1 w-full rounded-md border border-stone-300 px-3 py-2 font-normal"
            />
          </label>
          <fieldset className="text-sm">
            <legend className="text-sm font-medium">Ürün tipi</legend>
            <label className="mr-4">
              <input
                type="radio"
                name="product-mode"
                checked={form.mode === "simple"}
                onChange={() => patch({ mode: "simple" })}
              />{" "}
              Basit
            </label>
            <label>
              <input
                type="radio"
                name="product-mode"
                data-testid="admin-product-variable"
                checked={form.mode === "variable"}
                onChange={() => patch({ mode: "variable" })}
              />{" "}
              Varyasyonlu
            </label>
          </fieldset>
        </div>
        {form.mode === "simple" ? (
          <div className="flex flex-wrap items-end gap-4">
            <label className="text-sm">
              Fiyat
              <input
                data-testid="admin-product-price"
                type="number"
                min="0"
                value={form.price}
                onChange={(event) => patch({ price: event.target.value })}
                className="mt-1 block rounded-md border border-stone-300 px-3 py-2"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.inStock}
                onChange={(event) => patch({ inStock: event.target.checked })}
              />
              Stokta
            </label>
          </div>
        ) : null}
      </FormSection>
      <FormSection title="Kategoriler" contentClassName="space-y-2">
        <CategoryCheckboxList
          categories={catalog.categories || []}
          selectedIds={form.categoryIds}
          onChange={(categoryIds) => patch({ categoryIds })}
        />
      </FormSection>
      <FormSection title="Görseller">
        <div className="flex flex-wrap gap-3">
          {form.images.map((image, index) => (
            <div key={`${image}-${index}`} className="w-28">
              <div
                data-testid="admin-product-image"
                className="group relative h-28 w-28"
              >
                <img
                  src={resolveAssetUrl(image)}
                  alt=""
                  className="h-28 w-28 rounded-md border border-stone-200 object-cover"
                />
                <button
                  type="button"
                  aria-label="Görseli düzenle"
                  disabled={!productSlug}
                  onClick={() => {
                    setImageModal({
                      mode: "edit",
                      index,
                      initialImage: image,
                    });
                  }}
                  className="absolute inset-0 cursor-pointer rounded-md bg-stone-950/50 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 disabled:cursor-not-allowed"
                />
                <button
                  type="button"
                  aria-label="Sil"
                  onClick={() => {
                    patch({
                      images: form.images.filter(
                        (_, imageIndex) => imageIndex !== index
                      ),
                    });
                  }}
                  className="absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-white/20"
                >
                  <Trash2 className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-1 flex flex-col text-xs">
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      images: [
                        image,
                        ...form.images.filter((item) => item !== image),
                      ],
                    })
                  }
                >
                  Ana Görsel Yap
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (index === 0) return;
                    const images = [...form.images];
                    [images[index - 1], images[index]] = [
                      images[index],
                      images[index - 1],
                    ];
                    patch({ images });
                  }}
                >
                  Yukarı Taşı
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-1.5">
          <button
            type="button"
            data-testid="admin-product-add-image"
            disabled={!productSlug}
            onClick={() =>
              setImageModal({ mode: "add", index: null, initialImage: null })
            }
            className="inline-flex items-center gap-2 rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-800 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ImagePlus className="h-4 w-4" />
            Görsel ekle
          </button>
          {!productSlug ? (
            <p className="text-xs text-stone-500">
              Görsel eklemek için önce ürün adı veya kısa ad girin.
            </p>
          ) : null}
        </div>
        <AdminImageModal
          open={imageModal !== null}
          mode={imageModal?.mode || "add"}
          initialImage={imageModal?.initialImage ?? null}
          productSlug={productSlug}
          onClose={() => setImageModal(null)}
          onSaved={handleImageSaved}
        />
      </FormSection>
      <FormSection title="Öne çıkanlar" contentClassName="space-y-2">
        {form.highlights.map((highlight, index) => (
          <div key={index} className="flex gap-2">
            <input
              aria-label="Öne çıkan"
              value={highlight}
              onChange={(event) =>
                patch({
                  highlights: form.highlights.map((item, itemIndex) =>
                    itemIndex === index ? event.target.value : item
                  ),
                })
              }
              className="flex-1 rounded-md border border-stone-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() =>
                patch({
                  highlights: form.highlights.filter(
                    (_, itemIndex) => itemIndex !== index
                  ),
                })
              }
              className="inline-flex items-center gap-1 text-sm text-red-700"
            >
              <Trash2 className="h-4 w-4" />
              Sil
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => patch({ highlights: [...form.highlights, ""] })}
          className="inline-flex items-center gap-1 text-sm"
        >
          <ListPlus className="h-4 w-4" />
          Madde ekle
        </button>
      </FormSection>
      <FormSection title="Açıklama" contentClassName="space-y-2">
        <div className="flex w-full items-center gap-2 text-sm">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => wrapDescription("<h2>", "</h2>")}
              className={descriptionFormatClass}
            >
              <Heading2 className="h-4 w-4" />
              Başlık
            </button>
            <button
              type="button"
              onClick={() => wrapDescription("<strong>", "</strong>")}
              className={descriptionFormatClass}
            >
              <Bold className="h-4 w-4" />
              Kalın
            </button>
            <button
              type="button"
              onClick={() => wrapDescription("<ul><li>", "</li></ul>")}
              className={descriptionFormatClass}
            >
              <List className="h-4 w-4" />
              Liste
            </button>
            <button
              type="button"
              onClick={() => wrapDescription("<p>", "</p>")}
              className={descriptionFormatClass}
            >
              <Pilcrow className="h-4 w-4" />
              Paragraf
            </button>
          </div>
          <button
            type="button"
            data-testid="admin-description-preview"
            onClick={() => patch({ showPreview: !form.showPreview })}
            className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 transition-colors hover:bg-stone-100"
          >
            {form.showPreview ? (
              <Pencil className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
            {form.showPreview ? "Düzenle" : "Önizleme"}
          </button>
        </div>
        {form.showPreview ? (
          <div
            className="rounded-md border border-stone-200 bg-white p-4 text-sm"
            dangerouslySetInnerHTML={{ __html: form.descriptionHtml }}
          />
        ) : (
          <textarea
            ref={descriptionRef}
            aria-label="Açıklama"
            value={form.descriptionHtml}
            onChange={(event) => patch({ descriptionHtml: event.target.value })}
            rows={8}
            className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm"
          />
        )}
      </FormSection>
      <FormSection title="Teknik bilgiler" contentClassName="space-y-2">
        {form.specs.map((row, index) => (
          <div key={index} className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <input
              aria-label="Özellik adı"
              value={row.key}
              onChange={(event) =>
                patch({
                  specs: form.specs.map((item, itemIndex) =>
                    itemIndex === index
                      ? { ...item, key: event.target.value }
                      : item
                  ),
                })
              }
              className="rounded-md border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              aria-label="Özellik değeri"
              value={row.value}
              onChange={(event) =>
                patch({
                  specs: form.specs.map((item, itemIndex) =>
                    itemIndex === index
                      ? { ...item, value: event.target.value }
                      : item
                  ),
                })
              }
              className="rounded-md border border-stone-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() =>
                patch({
                  specs: form.specs.filter(
                    (_, itemIndex) => itemIndex !== index
                  ),
                })
              }
              className="inline-flex items-center gap-1 text-sm text-red-700"
            >
              <Trash2 className="h-4 w-4" />
              Sil
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            patch({ specs: [...form.specs, { key: "", value: "" }] })
          }
          className="inline-flex items-center gap-1 text-sm"
        >
          <BetweenHorizontalStart className="h-4 w-4" />
          Satır ekle
        </button>
      </FormSection>
      <FormSection title="Nitelikler">
        {(catalog.attributes || []).map((attribute) => (
          <div key={attribute.slug}>
            <p className="text-sm font-medium">{attribute.name}</p>
            <div className="mt-1 flex flex-wrap gap-3">
              {(attribute.terms || []).map((term) => {
                const selected = form.selections.find(
                  (item) => item.slug === attribute.slug
                );
                return (
                  <label
                    key={term.slug}
                    className="flex items-center gap-1 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={selected?.termSlugs.includes(term.slug) || false}
                      onChange={() => toggleTerm(attribute.slug, term.slug)}
                    />
                    {term.swatch ? (
                      <span
                        className="inline-block h-3 w-3 rounded-full border border-stone-300"
                        style={{ backgroundColor: term.swatch }}
                      />
                    ) : null}
                    {term.name}
                  </label>
                );
              })}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed border-stone-300 p-3">
          <label className="text-sm">
            Nitelik
            <select
              value={form.newTermAttribute}
              onChange={(event) =>
                patch({ newTermAttribute: event.target.value })
              }
              className="mt-1 block rounded-md border border-stone-300 px-2 py-1"
            >
              {(catalog.attributes || []).map((attribute) => (
                <option key={attribute.slug} value={attribute.slug}>
                  {attribute.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Yeni terim
            <input
              value={form.newTermName}
              onChange={(event) => patch({ newTermName: event.target.value })}
              className="mt-1 block rounded-md border border-stone-300 px-2 py-1"
            />
          </label>
          <label className="text-sm">
            Renk
            <input
              value={form.newTermSwatch}
              onChange={(event) => patch({ newTermSwatch: event.target.value })}
              placeholder="#18181b"
              className="mt-1 block w-28 rounded-md border border-stone-300 px-2 py-1"
            />
          </label>
          <button
            type="button"
            onClick={createTerm}
            className="inline-flex items-center gap-2 rounded-md border border-stone-300 px-3 py-1.5 text-sm"
          >
            <TagPlus className="h-4 w-4" />
            Terim ekle
          </button>
        </div>
      </FormSection>
      {form.mode === "variable" ? (
        <FormSection title="Varyasyonlar">
          <div className="flex flex-wrap items-end gap-2">
            <button
              type="button"
              data-testid="admin-generate-variants"
              onClick={() =>
                patch({
                  variants: generateVariantRows(form.selections, form.variants),
                })
              }
              className="rounded-md bg-stone-800 px-3 py-2 text-sm font-medium text-white"
            >
              Varyasyonları Oluştur
            </button>
            <label className="text-sm">
              Toplu fiyat
              <input
                value={form.bulkPrice}
                onChange={(event) => patch({ bulkPrice: event.target.value })}
                className="mt-1 block w-28 rounded-md border border-stone-300 px-2 py-1"
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.bulkStock}
                onChange={(event) => patch({ bulkStock: event.target.checked })}
              />
              Toplu stok
            </label>
            <button
              type="button"
              onClick={() =>
                patch({
                  variants: form.variants.map((variant) => ({
                    ...variant,
                    ...(form.bulkPrice !== "" ? { price: form.bulkPrice } : {}),
                    inStock: form.bulkStock,
                  })),
                })
              }
              className="inline-flex items-center rounded-md border border-stone-300 bg-white px-3 py-2 text-sm"
            >
              Toplu uygula
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase text-stone-500">
                  <th className="px-2 py-1 text-sm font-medium text-stone-900 normal-case">
                    Terimler
                  </th>
                  <th className="px-2 py-1">SKU</th>
                  <th className="px-2 py-1">Fiyat</th>
                  <th className="px-2 py-1">Liste fiyatı</th>
                  <th className="px-2 py-1">Stok</th>
                  <th className="px-2 py-1">Görsel</th>
                </tr>
              </thead>
              <tbody>
                {form.variants.map((variant, index) => (
                  <tr key={index} data-testid="admin-variant-row">
                    <td className="px-2 py-1">
                      {Object.values(variant.terms || {}).join(" / ")}
                    </td>
                    <td className="px-2 py-1">
                      <input
                        aria-label="Varyant stok kodu"
                        value={variant.sku || ""}
                        onChange={(event) =>
                          patch({
                            variants: form.variants.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, sku: event.target.value }
                                : item
                            ),
                          })
                        }
                        className="w-32 rounded border border-stone-300 px-2 py-1"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        aria-label="Varyant fiyatı"
                        value={variant.price}
                        onChange={(event) =>
                          patch({
                            variants: form.variants.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, price: event.target.value }
                                : item
                            ),
                          })
                        }
                        className="w-24 rounded border border-stone-300 px-2 py-1"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        aria-label="Varyant liste fiyatı"
                        value={variant.regularPrice ?? ""}
                        onChange={(event) =>
                          patch({
                            variants: form.variants.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, regularPrice: event.target.value }
                                : item
                            ),
                          })
                        }
                        className="w-24 rounded border border-stone-300 px-2 py-1"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="checkbox"
                        aria-label="Varyant stokta"
                        checked={variant.inStock === true}
                        onChange={(event) =>
                          patch({
                            variants: form.variants.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, inStock: event.target.checked }
                                : item
                            ),
                          })
                        }
                      />
                    </td>
                    <td className="px-2 py-1">
                      <input
                        aria-label="Varyant görseli"
                        value={variant.image || ""}
                        onChange={(event) =>
                          patch({
                            variants: form.variants.map((item, itemIndex) =>
                              itemIndex === index
                                ? { ...item, image: event.target.value }
                                : item
                            ),
                          })
                        }
                        className="w-40 rounded border border-stone-300 px-2 py-1"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FormSection>
      ) : null}
      <button
        type="submit"
        data-testid="admin-product-save"
        className="inline-flex items-center gap-2 rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white"
      >
        <Save className="h-4 w-4" />
        Ürünü kaydet
      </button>
      {message ? (
        <p data-testid="admin-product-message" className="text-sm">
          {message}
        </p>
      ) : null}
      <AdminFeedbackHost />
    </form>
  );
}
