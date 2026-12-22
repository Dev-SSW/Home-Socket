import { apiBase } from "./api.js";
export const DEFAULT_PRODUCT_IMAGE = "/assets/products/placeholder.svg";

export function getProductImage(itemId) {
  const id = String(itemId ?? "");

  return /^\d+$/.test(id)
      ? `${apiBase}/public/item/${encodeURIComponent(id)}/image`
      : DEFAULT_PRODUCT_IMAGE;
}

export function getProductImageByKey(imageKey) {
  return imageKey
      ? `${apiBase}/public/item/image?imageKey=${encodeURIComponent(imageKey)}`
      : DEFAULT_PRODUCT_IMAGE;
}

export function installImageFallback() {
  document.addEventListener("error", (event) => {
    const img = event.target;
    if (img instanceof HTMLImageElement && img.matches("[data-product-image]") &&
        img.getAttribute("src") !== DEFAULT_PRODUCT_IMAGE) {
      img.src = DEFAULT_PRODUCT_IMAGE;
    }
  }, true);
}
