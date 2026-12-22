import { request, storage, apiBase, clearTokens, refreshTokens } from "./api.js";
import {getProductImage, getProductImageByKey, installImageFallback} from "./product-images.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const state = {
  currentView: "store",
  activeRequests: 0,
  itemPage: null,
  items: [],
  categories: [],
  cart: null,
  selectedCartIds: new Set(),
  checkoutCartItemIds: null,
  checkoutSubtotal: 0,
  checkoutCouponDiscount: 0,
  orderPage: null,
  adminCouponPage: null,
  orders: [],
  currentItem: null,
  wsClient: null,
};

const viewMeta = {
  home: {label:"HOME SOCKET",title:"스토어"},
  addresses: {label:"MY PAGE",title:"배송지 관리"},
  coupons: {label:"MY PAGE",title:"내 쿠폰"},
  reviews: {label:"MY PAGE",title:"내 리뷰 · 계정 설정"},
  "order-detail": {label:"ORDERS",title:"주문 상세"},
  store: { label: "Shop", title: "전체 상품" },
  auth: { label: "Account", title: "로그인 / 회원가입" },
  detail: { label: "Product", title: "상품 상세" },
  cart: { label: "Cart", title: "장바구니" },
  checkout: { label: "Checkout", title: "주문 / 결제" },
  orders: { label: "Orders", title: "주문 내역" },
  account: { label: "My", title: "마이페이지" },
  admin: { label: "Admin", title: "관리자" },
  realtime: { label: "Notice", title: "실시간 알림" },
};


function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function money(value) {
  const number = Number(value || 0);
  return `${number.toLocaleString("ko-KR")}원`;
}

function asNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isNaN(number) ? null : number;
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function compactBody(body) {
  return Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== "" && value !== null && value !== undefined),
  );
}

function renderLoading(selector, message = "불러오는 중입니다.") {
  const target = $(selector);
  if (!target) return;
  target.innerHTML = `<div class="loading-state"><span></span>${escapeHtml(message)}</div>`;
}

function setNetworkStatus(status = "ready") {
  const badgeEl = $("#networkBadge");
  if (!badgeEl) return;
  badgeEl.classList.remove("busy", "error");
  if (status === "busy") {
    badgeEl.classList.add("busy");
    badgeEl.textContent = "불러오는 중";
    return;
  }
  if (status === "error") {
    badgeEl.classList.add("error");
    badgeEl.textContent = "오류";
    return;
  }
  badgeEl.textContent = "준비됨";
}

function updateClock() {
  const label = $("#clockLabel");
  if (!label) return;
  label.textContent = new Date().toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function updateViewHeader(view) {
  const meta = viewMeta[view] || viewMeta.store;
  $("#currentViewLabel").textContent = meta.label;
  $("#currentViewTitle").textContent = meta.title;
  document.body.dataset.view = view;
}

function badge(value) {
  const labels = {ROLE_USER:"일반 회원",ROLE_ADMIN:"관리자",PAYMENT_PENDING:"결제 대기",PAYMENT_FAILED:"결제 실패",PAID:"결제 완료",READY:"배송 준비",SHIPPING:"배송 중",COMPLETE:"배송 완료",CANCELLED:"취소됨",APPROVED:"승인 완료",FAILED:"실패",AVAILABLE:"사용 가능",USED:"사용 완료",EXPIRED:"기간 만료"};
  const text = escapeHtml(labels[value] || value || "미제공");
  const red = ["CANCELLED", "PAYMENT_FAILED", "FAILED", "EXPIRED"].includes(value);
  const orange = ["PAYMENT_PENDING", "READY", "SHIPPING"].includes(value);
  const green = ["PAID", "COMPLETE", "APPROVED", "AVAILABLE"].includes(value);
  return `<span class="badge ${red ? "red" : orange ? "orange" : green ? "green" : ""}">${text}</span>`;
}

function toast(message, isError = false) {
  const box = $("#toast");
  box.textContent = message;
  box.style.background = isError ? "#991b1b" : "#182230";
  box.classList.remove("hidden");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.add("hidden"), 3200);
}

async function api(path, options = {}) {
  state.activeRequests += 1; setNetworkStatus("busy");
  try { return await request(path, options); }
  catch (error) { setNetworkStatus("error"); throw error; }
  finally {
    state.activeRequests -= 1;
    if (!state.activeRequests && !$("#networkBadge").classList.contains("error")) setNetworkStatus();
  }
}

function requireLogin() {
  if (!storage.token) {
    location.hash = "#auth";
    toast("로그인이 필요한 기능입니다.", true);
    return false;
  }
  return true;
}

function isAdmin() { return state.profile?.role === "ROLE_ADMIN"; }

function requireAdmin() {
  if (!requireLogin()) return false;
  if (!isAdmin()) {
    location.hash = "#store";
    toast("관리자 권한이 필요한 기능입니다.", true);
    return false;
  }
  return true;
}

function clearAuth() {
  clearTokens();
  state.profile = null; state.cart = null; state.orders = []; state.currentItem = null;
  state.checkoutCartItemIds = null; state.selectedCartIds = new Set(); state.orderPage = null;
  state.pendingOrder = null; state.reviewEditing = null; state.notifications = [];
  if (state.wsClient) state.wsClient.deactivate();
  state.wsClient = null;
  for (const id of ["orderForm","profileUpdateForm","passwordForm","addressForm","couponPublishForm","adminCategoryForm","adminItemForm","adminCouponForm","deliveryForm"]) {
    resetEditor(document.getElementById(id));
  }
  for (const id of ["profileBox","orderList","orderDetail","recentOrders","dashboardCoupons","cartList","addressList","userCouponList","userReviewList","adminUserList","adminCouponList","notificationList"]) {
    const target = document.getElementById(id); if (target) target.replaceChildren();
  }
  $("#paymentResult").textContent = ""; $("#wsLog").textContent = "";
  $("#wsForm").reset();
  setWsStatus("연결 안 됨");
}

function updateAuthUi() {
  const signed = Boolean(storage.token && state.profile);
  const admin = signed && isAdmin();
  const badgeEl = $("#authBadge");
  const logoutBtn = $("#logoutBtn");
  const loginLink = $(".primary-link");

  badgeEl.textContent = signed ? `${state.profile?.name || storage.username || "사용자"}${admin ? " · 관리자" : ""}` : "";
  badgeEl.classList.toggle("signed", signed);
  logoutBtn.classList.toggle("hidden", !signed);
  loginLink.textContent = signed ? "계정" : "로그인";
  loginLink.href = signed ? "#account" : "#auth";
  $$("[data-auth='user']").forEach((node) => node.classList.toggle("hidden", !signed));
  $$("[data-auth='guest']").forEach((node) => node.classList.toggle("hidden", signed));
  $$("[data-auth='admin']").forEach((node) => node.classList.toggle("hidden", !admin));
}

function setActiveNav(view) {
  $$("[data-nav]").forEach((node) => node.classList.toggle("active", node.dataset.nav === view));
}

function showView(view) {
  state.currentView = view;
  $$(".view").forEach(node => node.classList.toggle("hidden", node.id !== `view-${view}`));
  setActiveNav(view); updateViewHeader(view);
  document.title = `${viewMeta[view]?.title || "Home Socket"} · Home Socket`;
  window.scrollTo({top:0, behavior:"instant"});
}

async function route() {
  const [requested, id] = (location.hash.slice(1) || "home").split("/");
  const view = Object.hasOwn(viewMeta, requested) ? requested : "home";
  const protectedViews = new Set(["cart","checkout","orders","order-detail","account","addresses","coupons","reviews","realtime"]);
  if ((protectedViews.has(view) || view === "admin") && !requireLogin()) return;
  if (view === "admin" && !requireAdmin()) return;
  showView(view);
  if (view === "home") await loadFeatured();
  if (view === "store") await Promise.all([safeRun(loadItems),safeRun(loadCategories)]);
  if (view === "detail") {
    if (!/^\d+$/.test(id || "")) { $("#detailContainer").innerHTML = emptyState("상품을 선택해 주세요.", "#store", "전체 상품 보기"); return; }
    await loadItemDetail(id);
  }
  if (view === "cart") await loadCart();
  if (view === "checkout") await loadOrderPage();
  if (view === "orders") await loadOrders();
  if (view === "order-detail") await loadOrderDetail(id);
  if (view === "account") await loadDashboard();
  if (view === "addresses") await loadAddresses();
  if (view === "coupons") await loadUserCoupons();
  if (view === "reviews") await Promise.all([safeRun(loadProfile),safeRun(loadUserReviews)]);
  if (view === "admin") {
    const tab = ["catalog","coupon","delivery"].includes(id) ? id : "catalog";
    switchAdminTab(tab);
    if (tab === "catalog") await Promise.all([safeRun(loadCategories),safeRun(() => loadAdminItems(0))]);
    if (tab === "coupon") await loadAdminCoupons(0);
    if (tab === "delivery") await loadUsers(0);
  }
}

async function safeRun(fn) {
  try { return await fn(); }
  catch (error) { toast(error.message || "요청 처리 중 오류가 발생했습니다.", true); return null; }
}

function productInitial(name) {
  return escapeHtml(String(name || "HS").slice(0, 2).toUpperCase());
}

function renderItems(page) {
  state.itemPage = page; state.items = page?.content || [];
  $("#itemGrid").innerHTML = state.items.length ? state.items.map(productCard).join("") : emptyState("등록된 상품이 없습니다. 새로운 초록을 준비하고 있어요.");
  $("#itemPager").innerHTML = pager(page, "page-items");
}

async function loadItems() {
  renderLoading("#itemGrid", "상품을 불러오는 중입니다.");
  const data = formData($("#storeFilterForm"));
  const params = new URLSearchParams();
  params.set("page", data.page || "0");
  params.set("size", data.size || "12");
  if (data.sort) params.append("sort", data.sort);

  const categoryId = asNumber(data.categoryId);
  const path = categoryId
    ? `/public/item/getItemsByCategory/${categoryId}?${params}`
    : `/public/item/getAllItem?${params}`;

  const page = await api(path, { auth: false });
  renderItems(page);
}

async function loadAllItems() {
  $("#storeFilterForm [name='page']").value = "0";
  $("#storeFilterForm [name='categoryId']").value = "";
  $("#categorySelection").textContent = "전체 상품";
  await loadItems();
}

function renderCategoryNode(category, admin = false) {
  return `<div class="tree-node"><button type="button" data-action="${admin ? "fill-category-form" : "select-category"}" data-id="${category.id}">${escapeHtml(category.name)}</button>
  ${admin ? `<small> ID ${category.id}</small><button class="small-button" type="button" data-action="fill-category-form" data-id="${category.id}">편집</button>` : ""}
  ${(category.children || []).length ? `<div class="tree-children">${category.children.map(c => renderCategoryNode(c,admin)).join("")}</div>` : ""}</div>`;
}

async function loadCategories() {
  renderLoading("#categoryTree"); renderLoading("#adminCategoryTree");
  const result = await api("/public/category/getRootCategory", {auth:false});
  state.categories = result?.categories || [];
  $("#categoryTree").innerHTML = state.categories.length ? state.categories.map(c => renderCategoryNode(c)).join("") : emptyState("등록된 카테고리가 없습니다.");
  $("#adminCategoryTree").innerHTML = state.categories.length ? state.categories.map(c => renderCategoryNode(c,true)).join("") : emptyState("카테고리를 먼저 등록해 주세요.");
  const select = $("#adminItemForm [name='categoryId']");
  const previous = select.value;
  select.innerHTML = '<option value="">카테고리 선택</option>' + flattenCategories(state.categories).map(c => `<option value="${c.id}">${escapeHtml(c.name)} (ID ${c.id})</option>`).join("");
  select.value = previous;
}

async function loadChildCategory(parentId) {
  renderLoading("#categoryTree", "하위 카테고리를 불러오는 중입니다.");
  const result = await api(`/public/category/getChildrenCategory/${parentId}`, { auth: false });
  const categories = result?.categories || [];
  $("#categoryTree").classList.remove("empty-state");
  $("#categoryTree").innerHTML = categories.length
    ? categories.map(renderCategoryNode).join("")
    : `<div class="empty-state">하위 카테고리가 없습니다.</div>`;
}

async function loadItemDetail(itemId) {
  $("#detailContainer").classList.remove("empty-state");
  renderLoading("#detailContainer", "상품 상세를 불러오는 중입니다.");
  state.currentItem = null;
  const item = await api(`/public/item/getItem/${itemId}`, { auth: false });
  if (location.hash !== `#detail/${itemId}`) return;
  state.currentItem = item;

  $("#detailContainer").classList.remove("empty-state");
  $("#detailContainer").innerHTML = `
    <div class="detail-hero">
      <div class="product-visual detail-visual">
        ${productImage(item.id, item.name, false)}
      </div>
      <div class="detail-copy">
        <p class="eyebrow">Product detail</p>
        <h2>${escapeHtml(item.name)}</h2>
        <div class="meta-row">
          <span>${badge(item.stock > 0 ? "판매중" : "품절")}</span>
          <span>재고 ${escapeHtml(item.stock)}</span>
          <span>평점 ${Number(item.avgStar || 0).toFixed(1)}</span>
        </div>
        <div class="price">${money(item.itemPrice)}</div>
        <div class="quantity-control">
          <button class="ghost-button" type="button" data-action="detail-qty-down">-</button>
          <input id="detailQuantity" type="number" min="1" max="${Math.max(1, item.stock)}" value="1" />
          <button class="ghost-button" type="button" data-action="detail-qty-up">+</button>
        </div>
        <a class="secondary-button" href="#cart">장바구니 이동</a><button class="primary-button" type="button" data-action="add-cart" data-id="${item.id}" data-quantity-source="#detailQuantity" ${item.stock > 0 ? "" : "disabled"}>장바구니 담기</button>
        ${isAdmin() ? `<button class="secondary-button" type="button" data-action="fill-admin-item" data-id="${item.id}">관리자 편집</button>` : ""}
      </div>
    </div>

    <div class="review-grid">
      <section class="content-panel">
        <h3>리뷰 작성/수정</h3><p class="subtle-text">로그인 후 리뷰를 작성할 수 있습니다.</p>
        <form id="reviewForm" class="form-grid">
          <input name="reviewId" type="hidden" />
          <label>제목 <input name="title" required /></label>
          <label>내용 <textarea name="comment"></textarea></label>
          <label>별점 <input name="star" type="number" min="0" max="5" step="0.5" value="5" required /></label>
          <button class="primary-button full" type="submit" ${storage.token ? "" : "disabled"}>저장</button>
        </form>
      </section>
      <section>
        <div class="section-title compact">
          <div><p>Reviews</p><h2>상품 리뷰</h2></div>
          <button class="ghost-button" type="button" data-action="load-item-reviews" data-id="${item.id}">새로고침</button>
        </div>
        <div id="itemReviewList" class="review-list empty-state">로그인 후 리뷰를 조회할 수 있습니다.</div>
      </section>
    </div>
  `;

  if (storage.token) await safeRun(() => loadItemReviews(item.id));
  if (state.reviewEditing && String(state.reviewEditing.itemId) === String(item.id)) {
    fillReviewForm(state.reviewEditing); state.reviewEditing = null;
  }
}

async function loadItemReviews(itemId, page = 0) {
  if (!requireLogin()) return;
  renderLoading("#itemReviewList");
  const result = await api(`/user/item/${itemId}/review/getItemReview/?page=${page}&size=5`);
  if (String(state.currentItem?.id) !== String(itemId)) return;
  renderReviews("#itemReviewList", result, "page-item-reviews");
}

function renderReviews(selector, result, pageAction) {
  const reviews = result?.content || [];
  const target = $(selector); target.classList.remove("empty-state");
  target.innerHTML = reviews.length ? reviews.map(review => {
    const owned = state.profile && String(review.userId) === String(state.profile.id);
    return `<article class="review-card"><h4>${escapeHtml(review.title)}</h4><div class="meta-row"><span>${escapeHtml(review.username)}</span><span>★ ${escapeHtml(review.star)} · ${escapeHtml(review.reviewDate)}</span></div>
    <p>${escapeHtml(review.comment)}</p><div class="table-actions"><a class="small-button" href="#detail/${review.itemId}">${escapeHtml(review.itemName || "상품 보기")}</a>
    ${owned ? `<button class="small-button primary" type="button" data-action="edit-review" data-review='${escapeHtml(JSON.stringify(review))}'>수정</button><button class="small-button danger" type="button" data-action="delete-review" data-id="${review.id}">삭제</button>` : ""}</div></article>`;
  }).join("") + pager(result,pageAction) : emptyState("아직 작성된 리뷰가 없습니다.");
}

async function addToCart(button) {
  if (!requireLogin()) return;
  const itemId = Number(button.dataset.id);
  const quantitySource = button.dataset.quantitySource;
  const quantity = quantitySource ? Number($(quantitySource)?.value || 1) : 1;
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("수량은 1개 이상의 정수로 입력해 주세요.");
  const item = await api(`/public/item/getItem/${itemId}`, {auth:false});
  if (quantity > item.stock) throw new Error(`재고가 부족합니다. 현재 재고: ${item.stock}개`);
  await api("/user/cart/addItem", {
    method: "POST",
    body: { itemId, quantity },
  });
  toast("장바구니에 담았습니다.");
  await safeRun(loadCart);
}

async function loadCart() {
  if (!requireLogin()) return;
  $("[data-action='go-checkout-selected']").disabled = true;
  const previousIds = state.cart ? new Set((state.cart.cartItemList || []).map(item => item.id)) : null;
  const selectedIds = new Set(state.selectedCartIds);
  renderLoading("#cartList", "장바구니를 불러오는 중입니다.");
  const cart = await api("/user/cart/getCart");
  state.cart = cart || { cartItemList: [], totalPrice: 0 };
  state.selectedCartIds = new Set((state.cart.cartItemList || [])
    .filter(item => !previousIds || !previousIds.has(item.id) || selectedIds.has(item.id)).map(item => item.id));
  await attachStock(state.cart.cartItemList || []);
  renderCart();

}

function renderCart() {
  const items = state.cart?.cartItemList || [];
  $("#cartList").innerHTML = items.length ? items.map(item => `<article class="cart-row"><input class="cart-check" aria-label="${escapeHtml(item.itemName)} 선택" type="checkbox" data-id="${item.id}" ${state.selectedCartIds.has(item.id) ? "checked" : ""}>
  <a class="line-product" href="#detail/${item.itemId}">${productImage(item.itemId,item.itemName)}<div><h3>${escapeHtml(item.itemName)}</h3><small>단가 ${money(item.price)}</small><div class="meta-row">${stockLabel(item)}</div></div></a>
  <div class="row-total"><div class="quantity-control"><input class="cart-quantity" aria-label="${escapeHtml(item.itemName)} 수량" data-id="${item.id}" type="number" min="1" step="1" value="${item.quantity}"><button class="small-button" type="button" data-action="update-cart-item" data-id="${item.id}">변경</button></div><strong>${money(item.totalPrice)}</strong> <button class="small-button danger" type="button" data-action="delete-cart-item" data-id="${item.id}">삭제</button></div></article>`).join("") : emptyState("장바구니가 비어 있어요.","#store","상품 둘러보기");
  updateCartSummary();
}

function syncCartSelection() {
  state.selectedCartIds = new Set(
    $$(".cart-check")
      .filter((input) => input.checked)
      .map((input) => Number(input.dataset.id)),
  );
  updateCartSummary();
}

async function updateCartItem(button) {
  const cartItemId = Number(button.dataset.id);
  const quantity = Number($(`.cart-quantity[data-id="${cartItemId}"]`)?.value || 1);
  if (!Number.isInteger(quantity) || quantity < 1) throw new Error("수량은 1개 이상의 정수로 입력해 주세요.");
  const cartItem = state.cart.cartItemList.find(item => item.id === cartItemId);
  const product = await api(`/public/item/getItem/${cartItem.itemId}`, {auth:false});
  if (quantity > product.stock) throw new Error(`재고가 부족합니다. 현재 재고: ${product.stock}개`);
  await api("/user/cart/updateItem", {
    method: "PUT",
    body: { cartItemId, quantity },
  });
  toast("수량을 변경했습니다.");
  await loadCart();
}

async function deleteCartItem(id) {
  await api(`/user/cart/${id}/deleteItem`, { method: "DELETE" });
  toast("상품을 삭제했습니다.");
  await loadCart();
}

async function deleteSelectedCart() {
  syncCartSelection();
  const ids = Array.from(state.selectedCartIds);
  if (!ids.length) return toast("삭제할 상품을 선택하세요.", true);
  await api("/user/cart/deleteItems", {
    method: "DELETE",
    body: { cartItemIds: ids },
  });
  toast("선택 상품을 삭제했습니다.");
  await loadCart();
}

async function clearCart() {
  await api("/user/cart/clearCart", { method: "DELETE" });
  toast("장바구니를 비웠습니다.");
  await loadCart();
}

function goToCheckoutWithSelected() {
  syncCartSelection();
  const ids = Array.from(state.selectedCartIds);
  if (!ids.length) {
    toast("주문할 상품을 선택하세요.", true);
    return;
  }
  state.checkoutCartItemIds = ids;
  location.hash = "#checkout";
}

async function loadOrderPage() {
  if (!requireLogin()) return;
  const form = $("#orderForm");
  form.elements.addressId.value = ""; form.elements.couponPublishId.value = ""; form.elements.cartItemIds.value = "";
  form.querySelector("button[type='submit']").disabled = true;
  state.checkoutSubtotal = 0; state.checkoutCouponDiscount = 0; updateCheckoutSummary(0);
  if (!state.pendingOrder) $("#paymentResult").textContent = "";
  renderLoading("#checkoutAddressList", "배송지를 불러오는 중입니다.");
  renderLoading("#checkoutCouponList", "쿠폰을 불러오는 중입니다.");
  renderLoading("#checkoutCartItems", "주문 상품을 불러오는 중입니다.");
  const data = await api("/user/order/getOrderPage");
  state.orderPage = data;
  await attachStock(data.cartItemResponses || []);
  renderOrderPage(data);
  const button = $("#orderForm button[type='submit']");
  button.disabled = Boolean(state.pendingOrder) || !form.elements.addressId.value || !form.elements.cartItemIds.value;
  if (state.pendingOrder) $("#paymentResult").innerHTML = `이미 생성된 주문 #${state.pendingOrder.id}이 있습니다. 결제 결과를 확인해 주세요. <a href="#order-detail/${state.pendingOrder.id}">주문 확인</a>`;
}

function renderOrderPage(data) {
  const addresses = data?.addressResponses || [];
  const coupons = (data?.couponPublishResponses || []).filter(coupon => coupon.status === "AVAILABLE");
  const allItems = data?.cartItemResponses || [];
  const requestedIds = state.checkoutCartItemIds?.length
    ? state.checkoutCartItemIds.map(Number)
    : allItems.map((item) => Number(item.id));
  const requestedIdSet = new Set(requestedIds);
  const items = allItems.filter((item) => requestedIdSet.has(Number(item.id)));
  const defaultAddress = addresses.find((address) => address.defaultAddress) || addresses[0];

  $("#checkoutAddressList").classList.remove("empty-state");
  $("#checkoutAddressList").innerHTML = addresses.length
    ? addresses
        .map(
          (address) => `
            <button class="option-card${defaultAddress?.id === address.id ? " selected" : ""}" type="button" data-action="select-checkout-address" data-id="${address.id}">
              <strong>#${address.id} ${escapeHtml(address.street)}</strong>
              <div>${escapeHtml(address.detailStreet)} (${escapeHtml(address.zipcode)})</div>
              ${address.defaultAddress ? '<span class="badge green">기본</span>' : ""}
            </button>
          `,
        )
        .join("")
    : `<div class="empty-state">등록된 배송지가 없습니다.</div>`;

  $("#checkoutCouponList").classList.remove("empty-state");
  $("#checkoutCouponList").innerHTML = coupons.length
    ? [
        `<button class="option-card selected" type="button" data-action="select-checkout-coupon" data-id="" data-discount="0">쿠폰 사용 안 함</button>`,
        ...coupons.map(
          (coupon) => `
            <button class="option-card" type="button" data-action="select-checkout-coupon" data-id="${coupon.id}" data-discount="${Number(coupon.discount || 0)}">
              <strong>#${coupon.id} ${escapeHtml(coupon.couponName)}</strong>
              <div>${money(coupon.discount)} · ${escapeHtml(coupon.validStart)} ~ ${escapeHtml(coupon.validEnd)}</div>
              ${badge(coupon.status)}
            </button>
          `,
        ),
      ].join("")
    : `<div class="empty-state">사용 가능한 쿠폰이 없습니다.</div>`;

  if (!items.length) {
    $("#checkoutCartItems").classList.add("empty-state");
    $("#checkoutCartItems").innerHTML = `<div class="empty-state">장바구니 상품이 없습니다.</div>`;
  } else {
    $("#checkoutCartItems").classList.remove("empty-state");
    $("#checkoutCartItems").innerHTML = `
      <table>
        <thead><tr><th>ID</th><th>상품</th><th>수량</th><th>합계</th></tr></thead>
        <tbody>${items
          .map(
            (item) => `
              <tr>
                <td>${item.id}</td>
                <td><a class="line-product" href="#detail/${item.itemId}">${productImage(item.itemId,item.itemName)}<div>${escapeHtml(item.itemName)}<div class="meta-row">${stockLabel(item)}</div></div></a></td>
                <td>${item.quantity}</td>
                <td>${money(item.totalPrice)}</td>
              </tr>
            `,
          )
          .join("")}</tbody>
      </table>
    `;
  }

  $("#orderForm [name='addressId']").value = defaultAddress?.id || "";
  $("#orderForm [name='couponPublishId']").value = "";
  $("#orderForm [name='cartItemIds']").value = items.map((item) => item.id).join(",");
  state.checkoutSubtotal = items.reduce((sum, item) => sum + Number(item.totalPrice || 0), 0);
  state.checkoutCouponDiscount = 0;
  updateCheckoutSummary(items.length);
}

function updateCheckoutSummary(selectedCount = parseIdList($("#orderForm [name='cartItemIds']")?.value).length) {
  const discount = state.checkoutCouponDiscount;
  $("#checkoutSelectedCount").textContent = `${selectedCount}개`;
  $("#checkoutSubtotal").textContent = money(state.checkoutSubtotal);
  $("#checkoutDiscount").textContent = discount ? `-${money(discount)}` : money(0);
  $("#checkoutTotalPrice").textContent = money(state.checkoutSubtotal - discount);
}

async function submitCheckout(event) {
  event.preventDefault();
  if (!requireLogin() || state.pendingOrder) return;
  const data = formData(event.target);
  const cartItemIds = parseIdList(data.cartItemIds); const addressId = asNumber(data.addressId);
  if (!addressId) throw new Error("배송지를 먼저 등록하고 선택해 주세요.");
  if (!cartItemIds.length) throw new Error("주문할 상품을 선택해 주세요.");
  if (state.checkoutSubtotal - state.checkoutCouponDiscount < 0) throw new Error("할인 금액이 상품 금액보다 큽니다. 다른 쿠폰을 선택해 주세요.");
  const items = (state.orderPage?.cartItemResponses || []).filter(item => cartItemIds.includes(item.id));
  await attachStock(items);
  if (items.some(item => item.productMissing || (item.currentStock !== undefined && item.quantity > item.currentStock))) throw new Error("품절 또는 재고가 부족한 상품이 있습니다. 장바구니를 확인해 주세요.");
  $("#paymentResult").textContent = "주문을 생성하고 있습니다.";
  let order;
  try {
    order = await api("/user/order/createCartOrder", {method:"POST",body:{addressId,couponPublishId:asNumber(data.couponPublishId),cartItemIds}});
  } catch (error) {
    $("#paymentResult").innerHTML = `주문 결과를 확인할 수 없습니다. ${escapeHtml(error.message)} <a href="#orders">주문 내역 확인</a>`;
    throw error;
  }
  state.pendingOrder = order;
  state.checkoutCartItemIds = null; state.itemPage = null;
  $("#checkoutTotalPrice").textContent = money(order.totalPrice);
  $("#paymentResult").textContent = `주문 #${order.id} · 서버 확정 금액 ${money(order.totalPrice)} · Mock 결제 처리 중`;
  try {
    const payment = await api("/user/payments/confirm", {method:"POST",body:{orderId:order.id,amount:order.totalPrice,mockResult:data.mockResult || "SUCCESS"}});
    const approved = payment.paymentStatus === "APPROVED" && payment.orderStatus === "PAID";
    $("#paymentResult").innerHTML = `${approved ? "Mock 결제가 완료되었습니다." : "Mock 결제가 승인되지 않았습니다."} 주문 #${payment.orderId} · 최종 금액 ${money(payment.amount)} · ${badge(payment.orderStatus)} ${badge(payment.paymentStatus)} <a href="#order-detail/${order.id}">주문 상세 확인</a>`;
    if (["PAID","PAYMENT_FAILED"].includes(payment.orderStatus)) $("#paymentResult").innerHTML += '<button class="secondary-button full" type="button" data-action="new-checkout">새 주문 준비</button>';
    toast(approved ? "Mock 결제가 완료되었습니다." : "Mock 결제 결과를 확인해 주세요.", !approved);
  } catch (error) {
    $("#paymentResult").innerHTML = `주문 #${order.id}이 생성되었으나 결제 결과를 확인할 수 없습니다. ${escapeHtml(error.message)} <a href="#order-detail/${order.id}">주문 상태 확인</a>`;
    toast("주문이 생성되었습니다. 주문 상세에서 결제 상태를 확인해 주세요.",true);
  }
  $("#orderForm button[type='submit']").disabled = true;
}

function parseIdList(value) {
  return String(value || "")
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((number) => Number.isFinite(number) && number > 0);
}

async function loadOrders(page = 0) {
  if (!requireLogin()) return;
  renderLoading("#orderList");
  state.orders = await api("/user/order/getOrderList") || [];
  state.orders.sort((a,b) => String(b.orderDate).localeCompare(String(a.orderDate)) || b.id-a.id);
  state.ordersPage = Number(page) || 0; renderOrders();
}

function renderOrders() {
  const page = clientPage(state.orders,state.ordersPage || 0,8);
  $("#orderList").innerHTML = page.content.length ? page.content.map(orderCard).join("") : emptyState("아직 주문 내역이 없습니다.","#store","상품 둘러보기");
  $("#orderPager").innerHTML = pager(page,"page-orders");
}

async function loadOrderDetail(id) {
  if (!requireLogin()) return;
  renderLoading("#orderDetail");
  // 서버의 소유자 검사를 대체하지 않습니다. 화면에서는 내 목록에 있는 주문만 요청합니다.
  const ownedOrders = await api("/user/order/getOrderList") || [];
  if (!ownedOrders.some(order => String(order.id) === String(id))) throw new Error("내 주문 목록에서 주문을 선택해 주세요.");
  const detail = await api(`/user/order/${encodeURIComponent(id)}/getOrderDetail`);
  state.orderDetail = detail;
  if (state.pendingOrder && String(state.pendingOrder.id) === String(id) && detail.orderStatus !== "PAYMENT_PENDING") state.pendingOrder = null;
  renderOrderDetail(detail);
}

function renderOrderDetail(detail) {
  const delivery = detail.deliveryResponse; const address = delivery?.addressResponse;
  const items = detail.orderItemResponses || [];
  const subtotal = items.reduce((sum,item) => sum+Number(item.totalPrice),0);
  $("#orderDetail").innerHTML = `
    <p class="subtle-text">주문 #${detail.id} · ${escapeHtml(detail.orderDate)}</p>
    <div class="layout-two">
      <section>${items.map(item => `
        <article class="list-card order-item">
          <a class="line-product" href="#detail/${item.itemId}">
            ${productImage(item.itemId,item.itemName)}
            <div><h3>${escapeHtml(item.itemName)}</h3>
              <small>상품 ID ${item.itemId} · 수량 ${item.quantity}개 · 단가 ${money(item.price)}</small>
            </div>
          </a><strong>${money(item.totalPrice)}</strong>
        </article>`).join("")}
      </section>
      <aside class="side-panel">
        <h2>배송 · 결제 정보</h2>
        <div class="meta-row">${badge(detail.orderStatus)} ${badge(delivery?.status)}</div>
        <p>배송 ID ${escapeHtml(delivery?.id)}<br>${escapeHtml(address?.street)} ${escapeHtml(address?.detailStreet)}<br>${escapeHtml(address?.zipcode)}</p>
        <dl class="summary-list">
          <div><dt>상품 합계</dt><dd>${money(subtotal)}</dd></div>
          <div><dt>상품·주문 금액 차이</dt><dd>${money(subtotal-Number(detail.totalPrice))}</dd></div>
          <div><dt>최종 주문 금액</dt><dd>${money(detail.totalPrice)}</dd></div>
        </dl>
        <p class="notice">표시된 차이는 응답의 상품 합계와 최종 금액을 비교한 값입니다. 사용 쿠폰 상세와 결제 이력은 서버에서 제공하지 않습니다.</p>
        ${canCancel(detail) ? `<button class="danger-button full" type="button" data-action="cancel-order" data-id="${detail.id}">주문 취소</button>` : `<p class="subtle-text">현재 상태에서는 주문을 취소할 수 없습니다.</p>`}
      </aside>
    </div>`;
}

async function cancelOrder(id) {
  if (!state.orderDetail || String(state.orderDetail.id) !== String(id) || !canCancel(state.orderDetail)) throw new Error("현재 주문은 취소할 수 없습니다.");
  if (!await confirmAction("주문을 취소할까요?", "배송 준비 상태의 주문만 취소할 수 있습니다.")) return;
  await api(`/user/order/${id}/cancelOrder`, {method:"DELETE"});
  state.itemPage = null; toast("주문을 취소했습니다."); await loadOrderDetail(id);
}

async function loadCurrentUser({ silent = false } = {}) {
  if (!storage.token) return null;
  try {
    const profile = await api("/user/getUser");
    state.profile = profile; storage.username = profile.username; storage.role = profile.role;
    updateAuthUi(); return profile;
  } catch (error) {
    if (error.status === 401) { clearAuth(); updateAuthUi(); }
    if (!silent) throw error;
    return null;
  }
}

async function loadProfile() {
  const profile = await loadCurrentUser();
  if (!profile) throw new Error("로그인 후 이용해 주세요.");
  $("#profileUpdateForm [name='name']").value = profile.name || "";
  $("#profileUpdateForm [name='birth']").value = profile.birth || "";
  $("#profileBox").innerHTML = `<h2>안녕하세요, ${escapeHtml(profile.name)}님</h2><p class="subtle-text">${escapeHtml(profile.username)} · 생일 ${escapeHtml(profile.birth)} · ${badge(profile.role)}</p>`;
}

async function updateProfile(event) {
  event.preventDefault();
  const data = compactBody(formData(event.target));
  await api("/user/updateUser", {
    method: "PUT",
    body: data,
  });
  toast("회원 정보를 수정했습니다.");
  await loadProfile();
}

async function updatePassword(event) {
  event.preventDefault();
  await api("/user/updatePassword", {
    method: "PUT",
    body: formData(event.target),
  });
  event.target.reset();
  clearAuth(); updateAuthUi(); location.hash = "#auth";
  toast("비밀번호가 변경되었습니다. 새 비밀번호로 다시 로그인해 주세요.");
}

async function deleteAccount() {
  if (!await confirmAction("정말 탈퇴하시겠습니까?", "회원 정보가 삭제됩니다. 이 작업을 진행하려면 확인을 눌러 주세요.")) return;
  await api("/user/deleteUser", { method: "DELETE" });
  clearAuth();
  updateAuthUi();
  toast("회원 탈퇴가 완료되었습니다.");
  location.hash = "#store";
}

async function loadAddresses() {
  renderLoading("#addressList", "배송지 목록을 불러오는 중입니다.");
  const addresses = await api("/user/address/getAllAddress");
  renderAddresses(addresses || []);
}

function renderAddresses(addresses) {
  if (!addresses.length) {
    $("#addressList").innerHTML = `<div class="empty-state">배송지가 없습니다.</div>`;
    return;
  }
  $("#addressList").innerHTML = `
    <table>
      <thead><tr><th>ID</th><th>주소</th><th>우편번호</th><th>기본</th><th>작업</th></tr></thead>
      <tbody>
        ${addresses
          .map(
            (address) => `
              <tr>
                <td>${address.id}</td>
                <td>${escapeHtml(address.street)} ${escapeHtml(address.detailStreet)}</td>
                <td>${escapeHtml(address.zipcode)}</td>
                <td>${address.defaultAddress ? badge("기본") : "-"}</td>
                <td>
                  <div class="table-actions">
                    <button class="small-button primary" type="button" data-action="edit-address" data-address='${escapeHtml(JSON.stringify(address))}'>수정</button>
                    <button class="small-button" type="button" data-action="set-default-address" data-id="${address.id}">기본</button>
                    <button class="small-button danger" type="button" data-action="delete-address" data-id="${address.id}">삭제</button>
                  </div>
                </td>
              </tr>
            `,
          )
          .join("")}
      </tbody>
    </table>
  `;
}

async function saveAddress(event) {
  event.preventDefault();
  const form = event.target;
  const data = formData(form);
  const addressId = data.addressId;
  const body = {
    street: data.street,
    detailStreet: data.detailStreet,
    zipcode: data.zipcode,
    defaultAddress: form.elements.defaultAddress.checked,
  };
  if (addressId) {
    await api(`/user/address/${addressId}/updateAddress`, { method: "PUT", body });
    toast("배송지를 수정했습니다.");
  } else {
    await api("/user/address/createAddress", { method: "POST", body });
    toast("배송지를 등록했습니다.");
  }
  resetAddressForm();
  await loadAddresses();
}

function resetAddressForm() {
  $("#addressForm").reset();
  $("#addressForm [name='addressId']").value = "";
}

function fillAddressForm(address) {
  const form = $("#addressForm");
  form.elements.addressId.value = address.id;
  form.elements.street.value = address.street || "";
  form.elements.detailStreet.value = address.detailStreet || "";
  form.elements.zipcode.value = address.zipcode || "";
  form.elements.defaultAddress.checked = Boolean(address.defaultAddress);
}

async function setDefaultAddress(id) {
  await api(`/user/address/${id}/updateDefault`, { method: "PUT" });
  toast("기본 배송지를 변경했습니다.");
  await loadAddresses();
}

async function deleteAddress(id) {
  await api(`/user/address/${id}/deleteAddress`, { method: "DELETE" });
  toast("배송지를 삭제했습니다.");
  await loadAddresses();
}

async function publishCoupon(event) {
  event.preventDefault();
  const couponId = asNumber(formData(event.target).couponId);
  await api(`/user/coupon/${couponId}/couponPublish/publishCoupon`, { method: "POST" });
  toast("쿠폰을 발급했습니다.");
  await loadUserCoupons();
}

async function loadUserCoupons() {
  renderLoading("#userCouponList", "쿠폰 목록을 불러오는 중입니다.");
  const coupons = await api("/user/coupon/couponPublish/getCouponPublish");
  renderUserCoupons(coupons || []);
}

function renderUserCoupons(coupons) {
  if (!coupons.length) {
    $("#userCouponList").innerHTML = `<div class="empty-state">보유 쿠폰이 없습니다.</div>`;
    return;
  }
  $("#userCouponList").innerHTML = `
    <table>
      <thead><tr><th>ID</th><th>쿠폰</th><th>할인</th><th>기간</th><th>상태</th></tr></thead>
      <tbody>${coupons
        .map(
          (coupon) => `
            <tr>
              <td>${coupon.id}</td>
              <td>${escapeHtml(coupon.couponName)}</td>
              <td>${money(coupon.discount)}</td>
              <td>${escapeHtml(coupon.validStart)} ~ ${escapeHtml(coupon.validEnd)}</td>
              <td>${badge(coupon.status)}</td>
            </tr>
          `,
        )
        .join("")}</tbody>
    </table>
  `;
}

async function saveReview(event) {
  event.preventDefault();
  if (!requireLogin() || !state.currentItem) return;
  const form = event.target;
  const data = formData(form);
  const body = {
    title: data.title,
    comment: data.comment,
    star: Number(data.star),
  };
  if (data.reviewId) {
    await api(`/user/item/review/${data.reviewId}/updateReview/`, { method: "PUT", body });
    toast("리뷰를 수정했습니다.");
  } else {
    await api(`/user/item/${state.currentItem.id}/review/createReview/`, { method: "POST", body });
    toast("리뷰를 작성했습니다.");
  }
  form.reset(); form.elements.reviewId.value = "";
  await loadItemReviews(state.currentItem.id);
}

async function loadUserReviews(page = 0) {
  renderLoading("#userReviewList");
  const result = await api(`/user/getUserReview/?page=${page}&size=5`);
  renderReviews("#userReviewList",result,"page-user-reviews");
}

function fillReviewForm(review) {
  if (String(review.userId) !== String(state.profile?.id)) return;
  if (state.currentView !== "detail" || String(state.currentItem?.id) !== String(review.itemId) || !$("#reviewForm")) {
    state.reviewEditing = review; location.hash = `#detail/${review.itemId}`; return;
  }
  const form = $("#reviewForm");
  form.elements.reviewId.value = review.id; form.elements.title.value = review.title || "";
  form.elements.comment.value = review.comment || ""; form.elements.star.value = review.star ?? 5;
  form.scrollIntoView({behavior:"smooth",block:"center"});
}

async function deleteReview(id) {
  await api(`/user/item/review/${id}/deleteReview/`, { method: "DELETE" });
  toast("리뷰를 삭제했습니다.");
  if (state.currentItem) await safeRun(() => loadItemReviews(state.currentItem.id));
  await safeRun(loadUserReviews);
}

async function login(event) {
  event.preventDefault();
  const data = formData(event.target);
  const result = await api("/public/login", {
    method: "POST",
    auth: false,
    body: data,
  });
  clearAuth();
  storage.token = result.token;
  storage.refreshToken = result.refreshToken;
  storage.username = data.username;
  updateAuthUi();
  await loadCurrentUser();
  toast("로그인했습니다.");
  event.target.reset(); $("#loginFeedback").textContent = "";
  location.hash = "#store";
}

async function signup(event) {
  event.preventDefault();
  await api("/public/signup", {
    method: "POST",
    auth: false,
    body: formData(event.target),
  });
  event.target.reset();
  toast("회원가입이 완료되었습니다. 로그인하세요.");
}

async function validateToken() {
  const token = storage.token;
  if (!token) return toast("검증할 토큰이 없습니다.", true);
  await api("/public/validateTest", {
    method: "POST",
    auth: false,
    body: { token },
  });
  toast("토큰이 유효합니다.");
}

async function renewToken() {
  await refreshTokens(); await loadCurrentUser(); toast("로그인 상태를 갱신했습니다.");
}

function logout() {
  clearAuth();
  updateAuthUi();
  toast("로그아웃했습니다.");
  location.hash = "#store";
}

function fillAdminItem(button) {
  if (busyActions.has("adminItemForm")) return;
  if (!requireAdmin()) return;
  const id = Number(button.dataset.id);
  const item = (state.adminItems || []).find(item => item.id === id) || state.items.find(item => item.id === id) || state.currentItem;
  if (!item || item.id !== id) return;
  const form = $("#adminItemForm");
  clearImagePreview();
  $("#adminImagePreview").src = getProductImage(item.id);
  $("#adminImageStatus").textContent = "현재 이미지입니다. 파일을 선택하면 교체할 수 있습니다.";
  form.elements.itemId.value = item.id; form.elements.name.value = item.name || "";
  form.elements.stock.value = item.stock ?? 0; form.elements.itemPrice.value = item.itemPrice ?? 0;
  form.elements.categoryId.required = false; form.elements.categoryId.disabled = true;
  location.hash = "#admin/catalog";
}

function fillCategoryForm(button) {
  if (!requireAdmin()) return;
  const id = Number(button.dataset.id);
  const category = findCategoryById(state.categories, id);
  if (!category) return;
  const form = $("#adminCategoryForm");
  form.elements.categoryId.value = category.id;
  form.elements.name.value = category.name || "";
  form.elements.depth.value = category.depth ?? 0;
  form.elements.orderIndex.value = category.orderIndex ?? 0;
  form.elements.parentId.value = "";
  $("#adminCategoryForm").closest("details").open = true;
  form.elements.depth.disabled = true; form.elements.parentId.disabled = true;
  location.hash = "#admin/catalog";
}

function findCategoryById(categories, id) {
  for (const category of categories || []) {
    if (category.id === id) return category;
    const child = findCategoryById(category.children, id);
    if (child) return child;
  }
  return null;
}

async function saveAdminCategory(event) {
  event.preventDefault();
  if (!requireAdmin()) return;
  const data = formData(event.target);
  const id = data.categoryId;
  if (id) {
    await api(`/admin/category/updateCategory/${id}`, {
      method: "PUT",
      body: compactBody({
        name: data.name,
        orderIndex: asNumber(data.orderIndex),
      }),
    });
    toast("카테고리를 수정했습니다.");
  } else {
    await api("/admin/category/createCategory", {
      method: "POST",
      body: {
        name: data.name,
        depth: Number(data.depth || 0),
        orderIndex: Number(data.orderIndex || 0),
        parentId: asNumber(data.parentId),
      },
    });
    toast("카테고리를 생성했습니다.");
  }
  resetEditor(event.target);
  await safeRun(loadCategories);
}

async function deleteCategory() {
  if (!requireAdmin()) return;
  const id = $("#adminCategoryForm [name='categoryId']").value || prompt("삭제할 카테고리 ID");
  if (!id) return;
  await api(`/admin/category/deleteCategory/${id}`, { method: "DELETE" });
  resetEditor($("#adminCategoryForm"));
  toast("카테고리를 삭제했습니다.");
  await safeRun(loadCategories);
}

let imagePreviewUrl = null;
function clearImagePreview() {
  if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
  imagePreviewUrl = null;
  $("#adminItemForm").elements.imageFile.value = "";
  $("#adminImagePreview").src = getProductImage(null);
}
function refreshProductImages(id) {
  const url = getProductImage(id);
  $$('img[data-product-image]').forEach(img => {
    if (img.dataset.productId === String(id) || img.id === "adminImagePreview") img.src = `${url}?v=${Date.now()}`;
  });
}
async function uploadAdminImage() {
  const form = $("#adminItemForm");
  const id = form.elements.itemId.value;
  const file = form.elements.imageFile.files[0];
  if (!id || !file) throw new Error("저장된 상품과 업로드할 파일을 선택하세요.");
  const status = $("#adminImageStatus");
  if (file.size > 5 * 1024 * 1024 || !["image/jpeg","image/png","image/webp"].includes(file.type)) {
    status.textContent = "JPEG, PNG, WebP 파일을 최대 5MB까지 선택하세요.";
    throw new Error(status.textContent);
  }
  status.textContent = "이미지 업로드 중…";
  const body = new FormData(); body.append("file",file);
  try {
    await api(`/admin/item/${id}/image`,{method:"POST",body});
    clearImagePreview(); refreshProductImages(id);
    status.textContent = "상품 이미지가 저장되었습니다.";
  } catch (error) {
    status.textContent = `상품은 유지됩니다. 이미지 업로드 실패: ${error.message} 파일을 유지했으니 재시도할 수 있습니다.`;
    throw error;
  }
}
async function saveAdminItem(event) {
  event.preventDefault();
  if (!requireAdmin()) return;
  const form = event.target, data = formData(form);
  const body = {name:data.name,stock:Number(data.stock || 0),itemPrice:Number(data.itemPrice || 0)};
  const result = data.itemId
    ? await api(`/admin/item/updateItem/${data.itemId}`,{method:"PUT",body})
    : await api(`/admin/category/${data.categoryId}/item/createItem/`,{method:"POST",body});
  const id = data.itemId || result?.id;
  if (!id) throw new Error("상품 저장 응답에서 ID를 확인하지 못했습니다. 목록을 새로 조회하세요.");
  form.elements.itemId.value = id;
  form.elements.categoryId.disabled = true; form.elements.categoryId.required = false;
  toast("상품 정보가 저장되었습니다.");
  $("#adminImageStatus").textContent = "상품 정보가 저장되었습니다. 이미지 변경은 없습니다.";
  if (form.elements.imageFile.files.length) {
    try { await uploadAdminImage(); } catch (error) { toast("상품 저장 성공 · 이미지 업로드 실패. 재시도해 주세요.",true); }
  }
  state.itemPage = null;
  await safeRun(() => loadAdminItems(0));
}

async function deleteItem() {
  if (!requireAdmin()) return;
  const id = $("#adminItemForm [name='itemId']").value || prompt("삭제할 상품 ID");
  if (!id) return;
  await api(`/admin/item/deleteItem/${id}`, { method: "DELETE" });
  resetEditor($("#adminItemForm"));
  toast("상품을 삭제했습니다.");
  state.itemPage = null;
  await safeRun(() => loadAdminItems(0));
}

async function loadAdminCoupons(page = 0) {
  if (!requireAdmin()) return;
  const pageNumber = Number.isFinite(Number(page)) ? Number(page) : 0;
  renderLoading("#adminCouponList", "쿠폰 목록을 불러오는 중입니다.");
  const result = await api(`/admin/coupon/getAllCoupon?page=${pageNumber}&size=20`);
  state.adminCouponPage = result;
  renderAdminCoupons(result || []);
}

function renderAdminCoupons(result) {
  const coupons = Array.isArray(result) ? result : result?.content || [];
  const pageNumber = Array.isArray(result) ? 0 : result.pageable?.pageNumber ?? result.number ?? 0;
  if (!coupons.length) {
    $("#adminCouponList").innerHTML = `<div class="empty-state">쿠폰이 없습니다.</div>`;
    return;
  }
  $("#adminCouponList").innerHTML = `
    <table>
      <thead><tr><th>ID</th><th>쿠폰</th><th>할인</th><th>기간</th><th>발급 후</th><th>작업</th></tr></thead>
      <tbody>${coupons
        .map(
          (coupon) => `
            <tr>
              <td>${coupon.id}</td>
              <td>${escapeHtml(coupon.name)}</td>
              <td>${money(coupon.discount)}</td>
              <td>${escapeHtml(coupon.validStart)} ~ ${escapeHtml(coupon.validEnd)}</td>
              <td>${escapeHtml(coupon.afterIssue)}일</td>
              <td><button class="small-button primary" type="button" data-action="edit-coupon" data-coupon='${escapeHtml(JSON.stringify(coupon))}'>편집</button></td>
            </tr>
          `,
        )
        .join("")}</tbody>
    </table>
    ${
      Array.isArray(result)
        ? ""
        : `<div class="pager">
            <button class="ghost-button" type="button" data-action="page-admin-coupons" data-page="${Math.max(0, pageNumber - 1)}" ${result.first ? "disabled" : ""}>이전</button>
            <button class="ghost-button" type="button" disabled>${pageNumber + 1} / ${Math.max(1, result.totalPages || 1)}</button>
            <button class="ghost-button" type="button" data-action="page-admin-coupons" data-page="${pageNumber + 1}" ${result.last ? "disabled" : ""}>다음</button>
          </div>`
    }
  `;
}

function fillCouponForm(coupon) {
  const form = $("#adminCouponForm");
  form.elements.couponId.value = coupon.id;
  form.elements.name.value = coupon.name || "";
  form.elements.discount.value = coupon.discount || 0;
  form.elements.validStart.value = coupon.validStart || "";
  form.elements.validEnd.value = coupon.validEnd || "";
  form.elements.afterIssue.value = coupon.afterIssue || "";
}

async function saveAdminCoupon(event) {
  event.preventDefault();
  if (!requireAdmin()) return;
  const data = formData(event.target);
  const body = {
    name: data.name,
    discount: Number(data.discount || 0),
    validStart: data.validStart,
    validEnd: data.validEnd,
    afterIssue: Number(data.afterIssue || 1),
  };
  if (data.couponId) {
    await api(`/admin/coupon/${data.couponId}/updateCoupon`, { method: "PUT", body });
    toast("쿠폰을 수정했습니다.");
  } else {
    await api("/admin/coupon/createCoupon", { method: "POST", body });
    toast("쿠폰을 생성했습니다.");
  }
  resetEditor(event.target);
  await loadAdminCoupons();
}

async function deleteCoupon() {
  if (!requireAdmin()) return;
  const id = $("#adminCouponForm [name='couponId']").value || prompt("삭제할 쿠폰 ID");
  if (!id) return;
  await api(`/admin/coupon/${id}/deleteCoupon`, { method: "DELETE" });
  resetEditor($("#adminCouponForm"));
  toast("쿠폰을 삭제했습니다.");
  await loadAdminCoupons();
}

async function updateDelivery(event) {
  event.preventDefault();
  if (!requireAdmin()) return;
  const data = formData(event.target);
  await api(`/admin/delivery/${data.deliveryId}/updateDeliveryStatus`, {
    method: "PUT",
    body: { status: data.status },
  });
  toast("배송 상태를 변경했습니다.");
}

async function loadUsers(page = 0) {
  if (!requireAdmin()) return;
  renderLoading("#adminUserList");
  const result = await api(`/admin/getAllUser?page=${Number(page) || 0}&size=10`);
  const users = result?.content || [];
  $("#adminUserList").innerHTML = users.length ? `<table><thead><tr><th>ID</th><th>아이디</th><th>이름</th><th>생일</th><th>권한</th></tr></thead><tbody>${users.map(user => `<tr><td>${user.id}</td><td>${escapeHtml(user.username)}</td><td>${escapeHtml(user.name)}</td><td>${escapeHtml(user.birth)}</td><td>${badge(user.role)}</td></tr>`).join("")}</tbody></table>${pager(result,"page-users")}` : emptyState("등록된 회원이 없습니다.");
}

function switchAdminTab(tab) {
  $$("[data-admin-tab]").forEach(node => node.classList.toggle("active", node.dataset.adminTab === tab));
  $$(".admin-section").forEach(node => node.classList.toggle("hidden", node.id !== `admin-${tab}`));
  $("#currentViewTitle").textContent = {catalog:"상품 · 카테고리 관리",coupon:"쿠폰 관리",delivery:"배송 · 회원 관리"}[tab];
}

function wsLog(message) {
  const box = $("#wsLog");
  const time = new Date().toLocaleTimeString("ko-KR");
  box.textContent += `[${time}] ${message}\n`;
  box.scrollTop = box.scrollHeight;
}

function connectWs() {
  const Stomp = window.StompJs;
  if (!requireLogin()) return;
  if (formData($("#wsForm")).subscribeType === "admin" && !isAdmin()) throw new Error("관리자 알림은 관리자만 구독할 수 있습니다.");
  if (!Stomp) {
    setWsStatus("연결 불가"); throw new Error("알림 라이브러리를 불러올 수 없습니다. 페이지를 새로고침해 주세요.");
  }
  const form = $("#wsForm");
  const data = formData(form);
  const token = storage.token;
  if (!token) {
    wsLog("JWT가 필요합니다.");
    return;
  }
  if (state.wsClient?.active) return;
  setWsStatus("연결 중");

  const destination =
    data.subscribeType === "admin" ? "/user/queue/admin-notifications" : "/user/queue/notifications";

  state.wsClient = new Stomp.Client({
    brokerURL: `${new URL(apiBase || location.origin).protocol === "https:" ? "wss:" : "ws:"}//${new URL(apiBase || location.origin).host}/ws`,
    connectHeaders: { Authorization: `Bearer ${token}` },
    reconnectDelay: 0, connectionTimeout: 10000,
    onConnect: () => {
      setWsStatus("연결됨"); wsLog("알림 연결 완료");
      state.wsClient.subscribe(destination, message => receiveNotification(message.body));
    },
    onStompError: (frame) => {
      setWsStatus("연결 오류"); state.wsClient.deactivate();
      wsLog(`인증 또는 구독 오류: ${frame.headers?.message || "알 수 없음"}`);
      if (frame.body) wsLog(frame.body);
    },
    onWebSocketError: () => { setWsStatus("연결 오류"); wsLog("연결 오류가 발생했습니다."); },
    onWebSocketClose: () => { setWsStatus("연결 끊김"); wsLog("연결이 끊어졌습니다. 연결 버튼으로 다시 연결하세요."); state.wsClient?.deactivate(); },
  });
  state.wsClient.activate();
}

function disconnectWs() {
  if (!state.wsClient) return;
  state.wsClient.deactivate();
  setWsStatus("연결 해제"); wsLog("연결을 해제했습니다.");
}

const actions = {
  "load-store": loadAllItems,
  "clear-category-filter": loadAllItems,
  "load-categories": loadCategories,
  "select-category": async (button) => {
    $("#storeFilterForm [name='page']").value = "0";
    $("#storeFilterForm [name='categoryId']").value = button.dataset.id;
    $("#categorySelection").textContent = findCategoryById(state.categories,Number(button.dataset.id))?.name || "카테고리 상품";
    await loadItems();
  },
  "load-child-category": (button) => loadChildCategory(button.dataset.id),
  "page-items": async (button) => {
    $("#storeFilterForm [name='page']").value = button.dataset.page;
    await loadItems();
  },
  "add-cart": addToCart,
  "detail-qty-down": () => {
    const input = $("#detailQuantity");
    input.value = Math.max(1, Number(input.value || 1) - 1);
  },
  "detail-qty-up": () => {
    const input = $("#detailQuantity");
    input.value = Math.min(Number(input.max || 9999), Number(input.value || 1) + 1);
  },
  "load-item-reviews": (button) => loadItemReviews(button.dataset.id),
  "load-cart": loadCart,
  "update-cart-item": updateCartItem,
  "delete-cart-item": (button) => deleteCartItem(button.dataset.id),
  "delete-selected-cart": deleteSelectedCart,
  "go-checkout-selected": goToCheckoutWithSelected,
  "clear-cart": clearCart,
  "load-order-page": loadOrderPage,
  "load-orders": () => loadOrders(0),
  "load-order-detail": (button) => { location.hash = `#order-detail/${button.dataset.id}`; },
  "cancel-order": (button) => cancelOrder(button.dataset.id),
  "load-profile": loadProfile,
  "load-addresses": loadAddresses,
  "reset-address-form": resetAddressForm,
  "edit-address": (button) => fillAddressForm(JSON.parse(button.dataset.address)),
  "set-default-address": (button) => setDefaultAddress(button.dataset.id),
  "delete-address": (button) => deleteAddress(button.dataset.id),
  "load-user-coupons": loadUserCoupons,
  "load-user-reviews": () => loadUserReviews(0),
  "delete-account": deleteAccount,
  "edit-review": (button) => fillReviewForm(JSON.parse(button.dataset.review)),
  "delete-review": (button) => deleteReview(button.dataset.id),
  "validate-token": validateToken,
  "renew-token": renewToken,
  "fill-admin-item": fillAdminItem,
  "fill-category-form": fillCategoryForm,
  "delete-category": deleteCategory,
  "delete-item": deleteItem,
  "load-admin-coupons": () => loadAdminCoupons(0),
  "page-admin-coupons": (button) => loadAdminCoupons(Number(button.dataset.page || 0)),
  "edit-coupon": (button) => fillCouponForm(JSON.parse(button.dataset.coupon)),
  "delete-coupon": deleteCoupon,
  "load-users": () => loadUsers(0),
  "connect-ws": connectWs,
  "disconnect-ws": disconnectWs,
};

function productImage(id, name, lazy = true, imageKey) {
  const src = imageKey === undefined
      ? getProductImage(id)
      : getProductImageByKey(imageKey);
  return `<img data-product-image data-product-id="${escapeHtml(id)}" src="${escapeHtml(src)}" alt="${escapeHtml(name || "상품 이미지")}" ${lazy ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async" width="600" height="600">`;
}

function productCard(item) {
  const inStock = Number(item.stock) > 0;
  return `<article class="item-card"><a class="product-link" href="#detail/${item.id}"><div class="product-visual">${productImage(item.id,item.name,true, item.imageKey ?? null)}</div><div class="item-copy"><h3>${escapeHtml(item.name)}</h3><div class="price">${money(item.itemPrice)}</div><div class="meta-row"><span>★ ${Number(item.avgStar || 0).toFixed(1)}</span><span>${inStock ? `재고 ${escapeHtml(item.stock)}개` : "품절"}</span></div></div></a><div class="item-actions"><a class="secondary-button" href="#detail/${item.id}">상세 보기</a><button class="primary-button" type="button" data-action="add-cart" data-id="${item.id}" ${inStock ? "" : "disabled"}>담기</button></div></article>`;
}

function emptyState(message, href, label) {
  return `<div class="empty-state">${escapeHtml(message)}${href ? `<a class="secondary-button" href="${href}">${escapeHtml(label)}</a>` : ""}</div>`;
}

function pager(result, action) {
  if (!result || Number(result.totalPages) <= 1) return "";
  const page = result.page ?? result.number ?? result.pageable?.pageNumber ?? 0;
  return `<div class="pager"><button class="ghost-button" type="button" data-action="${action}" data-page="${page-1}" ${page <= 0 ? "disabled" : ""}>이전</button><span>${page+1} / ${result.totalPages}</span><button class="ghost-button" type="button" data-action="${action}" data-page="${page+1}" ${page+1 >= result.totalPages ? "disabled" : ""}>다음</button></div>`;
}

function clientPage(items, page, size) {
  const totalPages = Math.ceil(items.length/size);
  const actual = Math.max(0,Math.min(page,Math.max(0,totalPages-1)));
  return {content:items.slice(actual*size,(actual+1)*size),page:actual,totalPages};
}

async function loadFeatured() {
  renderLoading("#featuredGrid");
  const result = await api("/public/item/getAllItem?page=0&size=3", {auth:false});
  $("#featuredGrid").innerHTML = result.content?.length ? result.content.map(productCard).join("") : emptyState("새로운 초록을 준비하고 있어요. 상품 등록 후 이곳에서 만나요.","#store","전체 상품 보기");
}

function flattenCategories(categories) {
  return categories.flatMap(category => [category,...flattenCategories(category.children || [])]);
}

async function loadAdminItems(page = 0) {
  renderLoading("#adminItemList");
  const result = await api(`/public/item/getAllItem?page=${page}&size=10`,{auth:false});
  state.adminItems = result.content || [];
  $("#adminItemList").innerHTML = state.adminItems.length ? `<table><thead><tr><th>ID</th><th>상품명</th><th>가격</th><th>재고</th><th>관리</th></tr></thead><tbody>${state.adminItems.map(item => `<tr><td>${item.id}</td><td><span class="line-product">${productImage(item.id,item.name)}${escapeHtml(item.name)}</span></td><td>${money(item.itemPrice)}</td><td>${item.stock}</td><td><button class="small-button" type="button" data-action="fill-admin-item" data-id="${item.id}">수정 · 삭제</button></td></tr>`).join("")}</tbody></table>` : emptyState("등록된 상품이 없습니다. 카테고리를 만든 뒤 상품을 등록해 주세요.");
  $("#adminItemPager").innerHTML = pager(result,"page-admin-items");
}

async function attachStock(items) {
  const results = new Map();
  const ids = [...new Set(items.map(item => item.itemId))];
  // 한 번에 최대 4개 요청으로 기존 상세 API를 사용합니다.
  for (let index = 0; index < ids.length; index += 4) {
    await Promise.all(ids.slice(index,index+4).map(async id => {
      try { results.set(id, await api(`/public/item/getItem/${id}`,{auth:false})); }
      catch (error) { results.set(id,{error}); }
    }));
  }
  for (const item of items) {
    const product = results.get(item.itemId);
    delete item.currentStock; delete item.productMissing;
    if (product?.error) item.productMissing = product.error.status === 404;
    else item.currentStock = product?.stock;
  }
}

function stockLabel(item) {
  if (item.productMissing) return "현재 판매 정보를 찾을 수 없습니다.";
  if (item.currentStock === undefined) return "재고 확인 불가 · 주문 시 서버에서 확인합니다.";
  if (item.currentStock === 0) return badge("품절");
  return item.quantity > item.currentStock ? `<span class="badge red">재고 부족 · ${item.currentStock}개 남음</span>` : `재고 ${item.currentStock}개`;
}

function updateCartSummary() {
  $("#cartSelectedCount").textContent = `${state.selectedCartIds.size}개`;
  const selected = (state.cart?.cartItemList || []).filter(item => state.selectedCartIds.has(item.id));
  $("#cartTotalPrice").textContent = money(selected.reduce((sum,item) => sum+Number(item.totalPrice),0));
  const blocked = selected.some(item => item.productMissing || (item.currentStock !== undefined && item.quantity > item.currentStock));
  $("[data-action='go-checkout-selected']").disabled = !selected.length || blocked;
}

function canCancel(detail) {
  return detail.deliveryResponse?.status === "READY" && detail.orderStatus !== "CANCELLED";
}

function orderCard(order) {
  return `<article class="list-card order-card"><a href="#order-detail/${order.id}"><strong>주문 #${order.id}</strong><p>${escapeHtml(order.orderDate)} · ${money(order.totalPrice)}</p></a><div class="meta-row">${badge(order.orderStatus)} ${badge(order.deliveryStatus)}<a class="small-button" href="#order-detail/${order.id}">상세 보기</a></div></article>`;
}

async function loadDashboard() {
  renderLoading("#profileBox"); renderLoading("#recentOrders"); renderLoading("#dashboardCoupons");
  await loadProfile();
  await Promise.all([
    safeRun(async () => {
      try {
        const orders = await api("/user/order/getOrderList") || [];
        orders.sort((a,b) => String(b.orderDate).localeCompare(String(a.orderDate)) || b.id-a.id);
        $("#recentOrders").innerHTML = `<p class="subtle-text">전체 주문 ${orders.length}건</p>`+(orders.length ? orders.slice(0,3).map(orderCard).join("") : emptyState("아직 주문이 없습니다."));
      } catch (error) { renderFailure("#recentOrders",error,"dashboard"); throw error; }
    }),
    safeRun(async () => {
      try {
        const coupons = await api("/user/coupon/couponPublish/getCouponPublish") || [];
        $("#dashboardCoupons").innerHTML = `<p>사용 가능 ${coupons.filter(c => c.status === "AVAILABLE").length}장</p>`+(coupons.length ? coupons.slice(0,3).map(coupon => `<p><strong>${escapeHtml(coupon.couponName)}</strong><br>${money(coupon.discount)} · ${badge(coupon.status)}<br><small>${escapeHtml(coupon.validStart)} ~ ${escapeHtml(coupon.validEnd)}</small></p>`).join("") : emptyState("보유 쿠폰이 없습니다."));
      } catch (error) { renderFailure("#dashboardCoupons",error,"dashboard"); throw error; }
    })
  ]);
}

function resetEditor(form) {
  form.reset();
  $$('input[type="hidden"]',form).forEach(input => { input.value = ""; });
  $$('input,select',form).forEach(input => { input.disabled = false; });
  if (form.id === "adminItemForm") {
    form.elements.categoryId.required = true; clearImagePreview();
    $("#adminImageStatus").textContent = "상품 저장 후 선택한 이미지를 업로드합니다.";
  }
}

function confirmAction(title, message) {
  const dialog = $("#confirmDialog");
  $("#confirmTitle").textContent = title; $("#confirmMessage").textContent = message;
  return new Promise(resolve => {
    dialog.returnValue = "cancel";
    dialog.addEventListener("close",() => resolve(dialog.returnValue === "confirm"),{once:true});
    dialog.showModal();
  });
}

function setWsStatus(message) {
  $("#wsStatus").textContent = message;
  $("#wsStatus").classList.toggle("green",message === "연결됨");
}

function receiveNotification(body) {
  let data;
  try { data = JSON.parse(body); } catch { data = {content:body}; }
  state.notifications = [{...data,receivedAt:new Date().toLocaleTimeString("ko-KR")},...(state.notifications || [])].slice(0,100);
  $("#notificationList").innerHTML = state.notifications.map(note => `<article class="review-card"><h3>${escapeHtml(note.title || "새 알림")}</h3><p>${escapeHtml(note.content)}</p><small>${escapeHtml(note.createdAt || note.receivedAt)}</small></article>`).join("");
  toast(data.title || "새 알림이 도착했습니다.");
}

// 재시도는 실패했던 조회의 인자를 유지합니다. 실패를 빈 목록으로 바꾸지 않습니다.
const retries = new Map();
function renderFailure(selector, error, retryKey) {
  const target = $(selector); if (!target) return;
  target.innerHTML = `<div class="error-state" role="alert"><h3>정보를 불러오지 못했습니다</h3><p>${escapeHtml(error.message)}</p><button class="danger-button" type="button" data-action="retry" data-key="${retryKey}">다시 시도</button>${error.status === 401 ? '<a class="secondary-button" href="#auth">로그인</a>' : ""}</div>`;
}
function withFailure(fn, selectors, key) {
  const wrapped = async (...args) => {
    retries.set(key,() => wrapped(...args));
    try { return await fn(...args); }
    catch (error) { selectors.forEach(selector => renderFailure(selector,error,key)); throw error; }
  };
  return wrapped;
}
loadFeatured = withFailure(loadFeatured,["#featuredGrid"],"featured");
loadItems = withFailure(loadItems,["#itemGrid"],"items");
loadCategories = withFailure(loadCategories,["#categoryTree","#adminCategoryTree"],"categories");
loadItemDetail = withFailure(loadItemDetail,["#detailContainer"],"detail");
loadItemReviews = withFailure(loadItemReviews,["#itemReviewList"],"item-reviews");
loadCart = withFailure(loadCart,["#cartList"],"cart");
loadOrderPage = withFailure(loadOrderPage,["#checkoutAddressList","#checkoutCouponList","#checkoutCartItems"],"checkout");
loadOrders = withFailure(loadOrders,["#orderList"],"orders");
loadOrderDetail = withFailure(loadOrderDetail,["#orderDetail"],"order-detail");
loadProfile = withFailure(loadProfile,["#profileBox"],"profile");
loadAddresses = withFailure(loadAddresses,["#addressList"],"addresses");
loadUserCoupons = withFailure(loadUserCoupons,["#userCouponList"],"coupons");
loadUserReviews = withFailure(loadUserReviews,["#userReviewList"],"reviews");
loadAdminItems = withFailure(loadAdminItems,["#adminItemList"],"admin-items");
loadAdminCoupons = withFailure(loadAdminCoupons,["#adminCouponList"],"admin-coupons");
loadUsers = withFailure(loadUsers,["#adminUserList"],"users");
loadDashboard = withFailure(loadDashboard,["#profileBox","#recentOrders","#dashboardCoupons"],"dashboard");
retries.set("dashboard",loadDashboard);

Object.assign(actions,{
  "new-checkout": () => { state.pendingOrder = null; return loadOrderPage(); },
  "retry": button => retries.get(button.dataset.key)?.(),
  "page-orders": button => { state.ordersPage = Number(button.dataset.page); renderOrders(); },
  "page-item-reviews": button => loadItemReviews(state.currentItem.id,Number(button.dataset.page)),
  "page-user-reviews": button => loadUserReviews(Number(button.dataset.page)),
  "page-users": button => loadUsers(Number(button.dataset.page)),
  "page-admin-items": button => loadAdminItems(Number(button.dataset.page)),
  "select-all-cart": () => { const all = $$(".cart-check"); const checked = all.every(input => input.checked); all.forEach(input => { input.checked = !checked; }); syncCartSelection(); },
  "reset-editor": button => resetEditor(document.getElementById(button.dataset.form)),
  "select-checkout-address": button => {
    $("#orderForm [name='addressId']").value = button.dataset.id;
    $$("#checkoutAddressList .option-card").forEach(node => node.classList.toggle("selected",node === button));
  },
  "select-checkout-coupon": button => {
    $("#orderForm [name='couponPublishId']").value = button.dataset.id;
    $$("#checkoutCouponList .option-card").forEach(node => node.classList.toggle("selected",node === button));
    state.checkoutCouponDiscount = Number(button.dataset.discount); updateCheckoutSummary();
  }
});

// 기존 로그인·CRUD 핸들러를 유지하고 폼/작업 단위로 중복 요청을 방지합니다.
const busyActions = new Set();
async function runInteraction(node, key, callback) {
  if (busyActions.has(key)) return;
  busyActions.add(key);
  const buttons = node.matches("form") ? $$("button",node) : [node];
  const previous = buttons.map(button => button.disabled);
  buttons.forEach(button => { button.disabled = true; }); node.setAttribute("aria-busy","true");
  try { await callback(); }
  catch (error) {
    toast(error.message || "요청에 실패했습니다.",true);
    if (key === "loginForm") $("#loginFeedback").textContent = error.message;
  } finally {
    buttons.forEach((button,index) => { button.disabled = previous[index]; });
    if (key === "orderForm" && state.pendingOrder) $("#orderForm button[type='submit']").disabled = true;
    node.removeAttribute("aria-busy"); busyActions.delete(key);
  }
}

document.addEventListener("click",event => {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const action = button.dataset.action; const handler = actions[action];
  if (!handler) return;
  event.preventDefault();
  runInteraction(button,action,async () => {
    if (["delete-cart-item","delete-selected-cart","clear-cart","delete-address","delete-review","delete-category","delete-item","delete-coupon"].includes(action)) {
      if (!await confirmAction("삭제할까요?","선택한 내용을 삭제하려면 확인을 눌러 주세요.")) return;
    }
    await handler(button,event);
  });
});

const submitHandlers = {
  loginForm:login,signupForm:signup,orderForm:submitCheckout,
  profileUpdateForm:updateProfile,passwordForm:updatePassword,addressForm:saveAddress,
  couponPublishForm:publishCoupon,adminCategoryForm:saveAdminCategory,adminItemForm:saveAdminItem,
  adminCouponForm:saveAdminCoupon,deliveryForm:updateDelivery,reviewForm:saveReview,
  storeFilterForm: async event => { event.target.elements.page.value = "0"; await loadItems(); }
};
document.addEventListener("submit",event => {
  const handler = submitHandlers[event.target.id];
  if (!handler) return;
  event.preventDefault();
  runInteraction(event.target,event.target.id,() => handler(event));
});
document.addEventListener("change",event => { if (event.target.matches(".cart-check")) syncCartSelection(); });
$("#logoutBtn").addEventListener("click",logout);
window.addEventListener("hashchange",() => safeRun(route));
window.addEventListener("auth-expired",() => { clearAuth(); updateAuthUi(); location.hash = "#auth"; toast("로그인이 만료되었습니다. 다시 로그인해 주세요.",true); });
installImageFallback();
updateAuthUi();
await safeRun(async () => {
  if (storage.token) await loadCurrentUser();
});
updateAuthUi();
await safeRun(route);

$("#adminItemForm").elements.imageFile.addEventListener("change", event => {
  if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
  const file = event.target.files[0];
  imagePreviewUrl = file ? URL.createObjectURL(file) : null;
  $("#adminImagePreview").src = imagePreviewUrl || getProductImage($("#adminItemForm").elements.itemId.value);
});
$("#retryItemImage").addEventListener("click", () => {
  if (requireAdmin()) runInteraction($("#adminItemForm"),"adminItemForm",uploadAdminImage);
});
$("#deleteItemImage").addEventListener("click", () => {
  if (!requireAdmin()) return;
  runInteraction($("#adminItemForm"),"adminItemForm",async () => {
    const id = $("#adminItemForm").elements.itemId.value;
    if (!id) throw new Error("이미지를 삭제할 상품을 먼저 선택하세요.");
    try {
      await api(`/admin/item/${id}/image`,{method:"DELETE"});
      clearImagePreview(); refreshProductImages(id);
      $("#adminImageStatus").textContent = "이미지 연결이 해제되었습니다.";
    } catch (error) { $("#adminImageStatus").textContent = error.message; throw error; }
  });
});
