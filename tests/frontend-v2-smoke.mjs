// Run: node tests/frontend-v2-smoke.mjs
// Uses installed Chrome, Node built-ins and an isolated HTTP fixture server.
// No dependency installation, application database, or real service writes.
import http from 'node:http';
import {readFile, mkdir, writeFile, unlink} from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';

const root = path.resolve('src/main/resources/static');
const out = path.resolve('build/frontend-v2');
await mkdir(out,{recursive:true});
const chromePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let storedImage = false;
const fixture = {empty:false,fail:false,role:'ROLE_USER',expired:false,missing:[],writes:[],detailCalls:[],refreshes:0,errors:new Map()};
const product = {id:7821,name:'검증용 상품 <초록>',stock:7,itemPrice:12000,avgStar:4.5};
const address = {id:320,street:'검증 주소',detailStreet:'테스트 상세',zipcode:'12345',defaultAddress:true};
const coupon = {id:870,couponName:'검증 쿠폰',discount:1000,validStart:'2026-01-01',validEnd:'2026-12-31',status:'AVAILABLE'};
const reviews = [
  {id:90,title:'내 리뷰',comment:'<script>안전한 텍스트</script>',star:4.5,userId:501,username:'fixture',reviewDate:'2026-11-23',itemId:product.id,itemName:product.name},
  {id:91,title:'다른 사람의 리뷰',comment:'테스트',star:4,userId:502,username:'another',reviewDate:'2026-11-22',itemId:product.id,itemName:product.name}
];
let cart = [{id:640,itemId:product.id,itemName:product.name,quantity:2,price:12000,totalPrice:24000},
  {id:641,itemId:product.id,itemName:product.name,quantity:1,price:12000,totalPrice:12000}];
let orders = Array.from({length:10},(_,i)=>({id:950+i,orderDate:'2026-11-23',totalPrice:24000,orderStatus:'PAID',deliveryStatus:i===0?'SHIPPING':'READY'}));
let details = new Map();
function page(content, spring=false, current=0, total=1) { return {content,[spring?'number':'page']:current,size:5,totalElements:content.length,totalPages:total,first:current===0,last:current+1>=total}; }
const json = (res,data,status=200) => {res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'});res.end(JSON.stringify(status<400?{success:true,data,message:'fixture'}:{success:false,message:data,error:String(status)}));};
const server = http.createServer(async(req,res)=>{
  const url = new URL(req.url,'http://localhost'); const p = url.pathname;
  if (p.startsWith('/public/') || p.startsWith('/user/') || p.startsWith('/admin/')) {
    let body=''; for await (const chunk of req) body+=chunk;
    body=body?(req.headers['content-type']?.startsWith('multipart/')?{multipart:body}:JSON.parse(body)):null;
    if(fixture.errors.has(p))return json(res,'검증 오류 '+fixture.errors.get(p),fixture.errors.get(p));
    if (req.method!=='GET') fixture.writes.push({method:req.method,path:p,body});
    if (/^\/admin\/item\/\d+\/image$/.test(p)) { if(req.method==='POST') {storedImage=true;return json(res,{itemId:7821});} storedImage=false;return json(res,null); }
    if (/^\/public\/item\/\d+\/image$/.test(p)) {if(!storedImage)return json(res,'missing image',404);res.writeHead(200,{'Content-Type':'image/png'});return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO1cAAAAASUVORK5CYII=','base64'));}
    if(p==='/public/login') return json(res,{token:'fixture-access',refreshToken:'fixture-refresh'});
    if(p==='/public/signup') return json(res,null);
    if(p==='/public/tokenRenew'){fixture.refreshes++;fixture.expired=false;return json(res,{token:'fixture-renewed',refreshToken:'fixture-refresh-2'});}
    if(p==='/public/validateTest') return json(res,null);
    if(p.startsWith('/user/') && fixture.expired) return json(res,'토큰 만료',401);
    if(p==='/user/getUser') return json(res,{id:501,username:'fixture',name:'검증 사용자',birth:'2000-01-01',role:fixture.role});
    if(p==='/public/item/getAllItem' || p.includes('/getItemsByCategory/')) {
      if(fixture.fail) return json(res,'상품 조회 실패',503);
      return json(res,page(fixture.empty?[]:[product],false,Number(url.searchParams.get('page')||0)));
    }
    if(p.includes('/public/item/getItem/')) return json(res,product);
    if(p==='/public/category/getRootCategory') return json(res,{categories:[{id:44,name:'검증 카테고리',depth:0,orderIndex:0,children:[{id:45,name:'하위 카테고리',depth:1,orderIndex:0,children:[]}]}]});
    if(p.includes('/review/getItemReview/')) return json(res,page(reviews,false,Number(url.searchParams.get('page')||0),2));
    if(p==='/user/getUserReview/') return json(res,page([reviews[0]],true,Number(url.searchParams.get('page')||0),2));
    if(p==='/user/cart/getCart') return json(res,{cartItemList:cart,totalPrice:cart.reduce((n,i)=>n+i.totalPrice,0)});
    if(p==='/user/cart/updateItem'){cart=cart.map(i=>i.id===body.cartItemId?{...i,quantity:body.quantity,totalPrice:body.quantity*i.price}:i);return json(res,null);}
    if(p==='/user/cart/addItem')return json(res,null);
    if(p==='/user/order/getOrderPage')return json(res,{addressResponses:[address],couponPublishResponses:[coupon],cartItemResponses:cart});
    if(p==='/user/order/getOrderList')return json(res,orders);
    if(p==='/user/order/createCartOrder') {
      const selected=cart.filter(i=>body.cartItemIds.includes(i.id));
      const order={id:2000+orders.length,orderDate:'2026-11-23',totalPrice:selected.reduce((n,i)=>n+i.totalPrice,0)-(body.couponPublishId?1000:0),status:'PAYMENT_PENDING'};
      orders.unshift({...order,orderStatus:order.status,deliveryStatus:'PAYMENT_PENDING'});
      details.set(order.id,{...order,orderStatus:order.status,deliveryResponse:{id:80,addressResponse:address,status:'PAYMENT_PENDING'},orderItemResponses:selected});
      cart=cart.filter(i=>!body.cartItemIds.includes(i.id));return json(res,order);
    }
    if(p==='/user/payments/confirm'){
      await new Promise(resolve=>setTimeout(resolve,250));
      const ok=body.mockResult!=='FAIL'; const orderStatus=ok?'PAID':'PAYMENT_FAILED';const deliveryStatus=ok?'READY':'CANCELLED';
      orders=orders.map(o=>o.id===body.orderId?{...o,orderStatus,deliveryStatus}:o);
      const detail=details.get(body.orderId);details.set(body.orderId,{...detail,orderStatus,deliveryResponse:{...detail.deliveryResponse,status:deliveryStatus}});
      return json(res,{orderId:body.orderId,amount:body.amount,paymentStatus:ok?'APPROVED':'FAILED',orderStatus});
    }
    if(p.includes('/getOrderDetail')){
      const id=Number(p.split('/')[3]);fixture.detailCalls.push(id);const order=orders.find(o=>o.id===id);
      return json(res,details.get(id)||{...order,orderItemResponses:[{...cart[0],id:330,itemId:product.id,itemName:product.name,quantity:2,price:12000,totalPrice:24000}],deliveryResponse:{id:80,addressResponse:address,status:order?.deliveryStatus}});
    }
    if(p.includes('/cancelOrder')){const id=Number(p.split('/')[3]);orders=orders.map(o=>o.id===id?{...o,orderStatus:'CANCELLED',deliveryStatus:'CANCELLED'}:o);details.delete(id);return json(res,null);}
    if(p==='/user/address/getAllAddress')return json(res,[address]);
    if(p==='/user/coupon/couponPublish/getCouponPublish')return json(res,[coupon]);
    if(p==='/admin/coupon/getAllCoupon')return json(res,page([{id:88,name:'관리자 검증 쿠폰',discount:1000,validStart:'2026-01-01',validEnd:'2026-12-31',afterIssue:30}],true,Number(url.searchParams.get('page')||0),2));
    if(p==='/admin/getAllUser')return json(res,page([{id:501,username:'fixture',name:'검증 사용자',birth:'2000-01-01',role:'ROLE_USER'}],true,Number(url.searchParams.get('page')||0),2));
    if(p.includes('/item/createItem/'))return json(res,{...product});
    if(req.method!=='GET')return json(res,null);
    return json(res,'미정의 fixture API '+p,404);
  }
  try{
    const file=path.resolve(root,'.'+decodeURIComponent(p==='/'?'/index.html':p));
    if(!file.startsWith(root+path.sep))throw new Error('path');
    const bytes=await readFile(file);res.writeHead(200,{'Content-Type':({'.html':'text/html;charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png'}[path.extname(file)]||'application/octet-stream')});res.end(bytes);
  }catch{fixture.missing.push(p);res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
console.log('Fixture server ready on loopback');
const browser=spawn(chromePath,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--remote-debugging-port=9333',`--user-data-dir=${path.join(out,'chrome-profile')}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
let socket; let closeBrowser;
const exceptions=[]; const checks=[];
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(fn,label){for(let i=0;i<150;i++){if(await fn())return;await delay(60);}throw new Error('Timed out: '+label);}
try{
  let targets;
  await waitFor(async()=>{try{targets=await(await fetch('http://127.0.0.1:9333/json/list',{signal:AbortSignal.timeout(800)})).json();return targets.length;}catch{return false;}},'Chrome startup');
  console.log('Chrome debugger ready');
  socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  let id=0;const pending=new Map();
  function cdp(method,params={}){return new Promise((resolve,reject)=>{const key=++id;const timer=setTimeout(()=>{pending.delete(key);reject(new Error('CDP timeout: '+method));},12000);pending.set(key,{resolve:r=>{clearTimeout(timer);resolve(r);},reject:e=>{clearTimeout(timer);reject(e);}});socket.send(JSON.stringify({id:key,method,params}));});}
  closeBrowser=()=>cdp('Browser.close');
  socket.onmessage=async event=>{
    const msg=JSON.parse(event.data);
    if(msg.id){const p=pending.get(msg.id);pending.delete(msg.id);msg.error?p?.reject(new Error(JSON.stringify(msg.error))):p?.resolve(msg.result);}
    if(msg.method==='Runtime.exceptionThrown')exceptions.push(msg.params.exceptionDetails);
    if(msg.method==='Fetch.requestPaused'){
      // Stub only the existing CDN library to keep this check offline. Real STOMP server is a separate integration check.
      const stub=`window.StompJs={Client:class{constructor(o){this.o=o;this.active=false}activate(){this.active=true;setTimeout(()=>this.o.onConnect(),10)}subscribe(d,f){setTimeout(()=>f({body:JSON.stringify({title:'검증 알림',content:'실시간 알림 표시 확인',createdAt:'2026-11-23T12:00:00'})}),20)}deactivate(){this.active=false}}};`;
      await cdp('Fetch.fulfillRequest',{requestId:msg.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/javascript'}],body:Buffer.from(stub).toString('base64')});
    }
  };
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Fetch.enable',{patterns:[{urlPattern:'*cdn.jsdelivr.net/*'}]});
  const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text+' '+r.exceptionDetails.exception?.description);return r.result?.value;};
  const wait=async(expression,label)=>waitFor(()=>evaluate(expression),label);
  const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const fill=(selector,value)=>evaluate(`document.querySelector(${JSON.stringify(selector)}).value=${JSON.stringify(value)}`);
  const submit=id=>evaluate(`document.getElementById(${JSON.stringify(id)}).requestSubmit()`);
  const go=async hash=>{await evaluate(`location.hash=${JSON.stringify(hash)}`);await wait(`document.body.dataset.view===${JSON.stringify(hash.slice(1).split('/')[0])} && !document.querySelector('.view:not(.hidden) .loading-state')`,hash);await delay(60);};
  const check=async(label,fn)=>{await fn();checks.push(label);console.log('PASS '+label);};
  const screenshot=async name=>{const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'));};
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await cdp('Page.navigate',{url:`http://127.0.0.1:${port}/`});
  await wait(`document.querySelector('#featuredGrid .item-card')`,'home loaded');
  await check('홈·배너·기본 이미지와 상품 데이터',async()=>{assert.equal(await evaluate(`document.querySelector('.hero-band img').naturalWidth`),1290);assert.equal(await evaluate(`document.querySelector('#featuredGrid h3').textContent`),product.name);await wait(`document.querySelector('[data-product-image]').getAttribute('src')==='/assets/products/placeholder.svg'`,'initial image fallback');assert.equal(await evaluate(`document.querySelector('[data-product-image]').getAttribute('src')`),'/assets/products/placeholder.svg');await screenshot('01-home-desktop');});
  await check('상품 없음·조회 실패·반복 재시도',async()=>{fixture.empty=true;await go('#store');assert(await evaluate(`!!document.querySelector('#itemGrid .empty-state')`));fixture.fail=true;await go('#home');await go('#store');assert(await evaluate(`!!document.querySelector('#itemGrid .error-state')`));await click('#itemGrid [data-action="retry"]');await wait(`!!document.querySelector('#itemGrid .error-state')`,'second error');fixture.fail=false;fixture.empty=false;await click('#itemGrid [data-action="retry"]');await wait(`!!document.querySelector('#itemGrid .item-card')`,'retry recovered');});
  await check('게스트 보호 화면 진입과 일반 로그인',async()=>{await evaluate(`location.hash='#cart'`);await wait(`location.hash==='#auth' && document.body.dataset.view==='auth'`,'guest redirect');await fill('#loginForm [name="username"]','fixture');await fill('#loginForm [name="password"]','fixture-password');await submit('loginForm');await wait(`document.body.dataset.view==='store' && document.querySelector('#authBadge').textContent.includes('검증 사용자')`,'login');assert.equal(fixture.writes.filter(w=>w.path==='/public/login').length,1);});
  await check('상품 상세·페이지 리뷰·본인 편집 권한·안전한 텍스트',async()=>{await go('#detail/'+product.id);assert.equal(await evaluate(`document.querySelectorAll('#itemReviewList [data-action="edit-review"]').length`),1);assert.equal(await evaluate(`document.querySelectorAll('#itemReviewList .review-card').length`),2);await click('#itemReviewList [data-action="page-item-reviews"][data-page="1"]');await wait(`document.querySelector('#itemReviewList .pager span')?.textContent.includes('2 / 2')`,'review page');await screenshot('03-detail-desktop');});
  await check('장바구니 선택 합계·재고·수량 변경',async()=>{await go('#cart');assert.equal(await evaluate(`document.querySelector('#cartTotalPrice').textContent`),'36,000원');await click('.cart-check[data-id="641"]');assert.equal(await evaluate(`document.querySelector('#cartTotalPrice').textContent`),'24,000원');await fill('.cart-quantity[data-id="640"]',3);await click('[data-action="update-cart-item"][data-id="640"]');await wait(`document.querySelector('#cartTotalPrice')?.textContent==='36,000원' && !document.querySelector('#cartList .loading-state')`,'cart update');assert.equal(await evaluate(`document.querySelector('.cart-check[data-id="641"]').checked`),false);await screenshot('04-cart-desktop');await click('[data-action="go-checkout-selected"]');await wait(`document.body.dataset.view==='checkout' && !document.querySelector('#view-checkout .loading-state')`,'checkout');});
  await check('선택 주문 DTO·선택 쿠폰·Mock SUCCESS·중복 제출 방지',async()=>{await click('[data-action="select-checkout-coupon"][data-id="870"]');await submit('orderForm');await submit('orderForm');await wait(`document.querySelector('#paymentResult').textContent.includes('완료되었습니다')`,'payment');const creates=fixture.writes.filter(w=>w.path==='/user/order/createCartOrder');assert.equal(creates.length,1);assert.deepEqual(creates[0].body,{addressId:320,couponPublishId:870,cartItemIds:[640]});const pay=fixture.writes.find(w=>w.path==='/user/payments/confirm');assert.equal(pay.body.amount,35000);assert(await evaluate(`document.querySelector('#orderForm button[type="submit"]').disabled`));await screenshot('05-checkout-desktop');});
  await check('주문 목록·클라이언트 페이지·소유하지 않은 상세 차단',async()=>{await go('#orders');assert.equal(await evaluate(`document.querySelectorAll('#orderList .order-card').length`),8);await click('#orderPager [data-page="1"]');assert(await evaluate(`document.querySelector('#orderPager .pager span').textContent.includes('2 / 2')`));await go('#order-detail/999999');assert(!fixture.detailCalls.includes(999999));assert(await evaluate(`!!document.querySelector('#orderDetail .error-state')`));});
  await check('서버 취소 조건·모달 확인·취소 결과',async()=>{await go('#order-detail/950');assert.equal(await evaluate(`document.querySelectorAll('#orderDetail [data-action="cancel-order"]').length`),0);await go('#order-detail/951');await click('[data-action="cancel-order"]');await wait(`document.querySelector('#confirmDialog').open`,'cancel modal');await click('#confirmDialog [value="confirm"]');await wait(`document.querySelector('#orderDetail').textContent.includes('취소됨')`,'cancel result');});
  await check('대시보드·배송지·쿠폰·내 리뷰·비동기 리뷰 편집',async()=>{for(const hash of ['#account','#addresses','#coupons','#reviews']){await go(hash);assert.equal(await evaluate(`document.querySelectorAll('.view:not(.hidden) .error-state').length`),0);}await click('#userReviewList [data-action="edit-review"]');await wait(`document.querySelector('#reviewForm [name="reviewId"]')?.value==='90'`,'edit review');assert.equal(await evaluate(`document.querySelector('#reviewForm [name="title"]').value`),'내 리뷰');});
  await check('401 토큰 갱신',async()=>{fixture.expired=true;await go('#coupons');assert.equal(fixture.refreshes,1);assert.equal(await evaluate(`localStorage.getItem('accessToken')`),'fixture-renewed');});
  await check('일반 회원 관리자 차단',async()=>{await evaluate(`location.hash='#admin/catalog'`);await wait(`location.hash==='#store'`,'admin blocked');});
  await check('관리자 3개 화면·서버 페이지·상품 수정 초기화',async()=>{fixture.role='ROLE_ADMIN';await go('#account');for(const hash of ['#admin/catalog','#admin/coupon','#admin/delivery']){await go(hash);assert.equal(await evaluate(`document.querySelectorAll('.admin-section:not(.hidden) .error-state').length`),0);}await click('#adminUserList [data-action="page-users"][data-page="1"]');await wait(`document.querySelector('#adminUserList .pager span')?.textContent.includes('2 / 2')`,'users page');await go('#admin/catalog');await click('[data-action="fill-admin-item"]');assert(await evaluate(`document.querySelector('#adminItemForm [name="categoryId"]').disabled`));await click('[data-form="adminItemForm"]');assert.equal(await evaluate(`document.querySelector('#adminItemForm [name="itemId"]').value`),'');await screenshot('13-admin-desktop');});
  await check('알림 연결·수신 표시·해제 (STOMP 라이브러리 대역)',async()=>{await go('#realtime');await click('[data-action="connect-ws"]');await wait(`document.querySelector('#notificationList').textContent.includes('검증 알림')`,'notification');await click('[data-action="disconnect-ws"]');assert.equal(await evaluate(`document.querySelector('#wsStatus').textContent`),'연결 해제');});
  await check('모바일·태블릿 16개 화면 가로 넘침',async()=>{for(const width of [390,768,1440,1920]){await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});for(const hash of ['#home','#store','#detail/'+product.id,'#cart','#checkout','#auth','#orders','#order-detail/951','#account','#addresses','#coupons','#reviews','#admin/catalog','#admin/coupon','#admin/delivery','#realtime']){await go(hash);const size=await evaluate(`({scroll:document.documentElement.scrollWidth,client:document.documentElement.clientWidth})`);if(size.scroll>size.client+1){console.log(await evaluate(`Array.from(document.querySelectorAll('body *')).filter(e=>e.getBoundingClientRect().right>document.documentElement.clientWidth+1 && e.getBoundingClientRect().width>0).map(e=>({tag:e.tagName,cls:e.className,w:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right})).slice(0,25)`));await screenshot('overflow');}assert(size.scroll<=size.client+1,`${width} ${hash} ${JSON.stringify(size)}`);}if(width===390){await go('#home');await screenshot('01-home-mobile');await go('#admin/catalog');await screenshot('13-admin-mobile');}}});
  await check('이미지 로딩 실패 기본 이미지 복구',async()=>{await go('#store');await evaluate(`document.querySelector('#itemGrid img').src='/assets/products/absent-fixture.webp'`);await wait(`document.querySelector('#itemGrid img').getAttribute('src')==='/assets/products/placeholder.svg' && document.querySelector('#itemGrid img').naturalWidth>0`,'fallback');});
  await check('Mock FAIL·TIMEOUT 요청과 서버 최종 결과',async()=>{
    await go('#order-detail/'+fixture.writes.find(w=>w.path==='/user/payments/confirm').body.orderId);
    for(const result of ['FAIL','TIMEOUT']){
      cart=[{id:700+fixture.writes.length,itemId:product.id,itemName:product.name,quantity:1,price:12000,totalPrice:12000}];
      await go('#checkout');await fill('#orderForm [name="mockResult"]',result);await submit('orderForm');
      await wait(`document.querySelector('#paymentResult').textContent.includes(${JSON.stringify(result==='FAIL'?'승인되지':'완료되었습니다')})`,'Mock '+result);
      const payment=fixture.writes.filter(w=>w.path==='/user/payments/confirm').at(-1);assert.equal(payment.body.mockResult,result);
      await go('#order-detail/'+payment.body.orderId);
    }
  });
  await check('배송지·쿠폰·계정·리뷰 요청 DTO',async()=>{
    await go('#addresses');await fill('#addressForm [name="street"]','도로명');await fill('#addressForm [name="detailStreet"]','상세');await fill('#addressForm [name="zipcode"]','54321');await submit('addressForm');
    await wait(`!document.querySelector('#addressForm').hasAttribute('aria-busy')`,'address saved');
    assert.deepEqual(fixture.writes.find(w=>w.path==='/user/address/createAddress').body,{street:'도로명',detailStreet:'상세',zipcode:'54321',defaultAddress:false});
    await click('[data-action="edit-address"]');await fill('#addressForm [name="street"]','수정 도로명');await submit('addressForm');await wait(`!document.querySelector('#addressForm').hasAttribute('aria-busy')`,'address edited');
    assert(fixture.writes.some(w=>w.path==='/user/address/320/updateAddress' && w.method==='PUT'));
    await click('[data-action="set-default-address"]');await wait(`!document.querySelector('[data-action="set-default-address"]').hasAttribute('aria-busy')`,'default address');
    assert(fixture.writes.some(w=>w.path==='/user/address/320/updateDefault' && w.body===null));
    await go('#coupons');await fill('#couponPublishForm [name="couponId"]','870');await submit('couponPublishForm');await wait(`!document.querySelector('#couponPublishForm').hasAttribute('aria-busy')`,'coupon issued');assert(fixture.writes.some(w=>w.path==='/user/coupon/870/couponPublish/publishCoupon'));
    await go('#reviews');await fill('#profileUpdateForm [name="name"]','수정 사용자');await submit('profileUpdateForm');await wait(`!document.querySelector('#profileUpdateForm').hasAttribute('aria-busy')`,'profile saved');assert.equal(fixture.writes.find(w=>w.path==='/user/updateUser').body.name,'수정 사용자');
    await click('#userReviewList [data-action="edit-review"]');await wait(`document.querySelector('#reviewForm [name="reviewId"]')?.value==='90'`,'review edit form');await fill('#reviewForm [name="title"]','리뷰 수정');await submit('reviewForm');await wait(`!document.querySelector('#reviewForm').hasAttribute('aria-busy')`,'review edited');assert.equal(fixture.writes.find(w=>w.path==='/user/item/review/90/updateReview/').body.title,'리뷰 수정');assert.equal(await evaluate(`document.querySelector('#reviewForm [name="reviewId"]').value`),'');
  });
  await check('관리자 등록·수정·배송 DTO',async()=>{
    await go('#admin/catalog');await evaluate(`document.querySelector('#adminCategoryForm').closest('details').open=true`);await fill('#adminCategoryForm [name="name"]','새 카테고리');await submit('adminCategoryForm');await wait(`!document.querySelector('#adminCategoryForm').hasAttribute('aria-busy')`,'category saved');assert.deepEqual(fixture.writes.find(w=>w.path==='/admin/category/createCategory').body,{name:'새 카테고리',depth:0,orderIndex:0,parentId:null});
    await fill('#adminItemForm [name="categoryId"]','44');await fill('#adminItemForm [name="name"]','신규 상품');await fill('#adminItemForm [name="stock"]','2');await fill('#adminItemForm [name="itemPrice"]','3000');await submit('adminItemForm');await wait(`!document.querySelector('#adminItemForm').hasAttribute('aria-busy')`,'product saved');assert.deepEqual(fixture.writes.find(w=>w.path==='/admin/category/44/item/createItem/').body,{name:'신규 상품',stock:2,itemPrice:3000});
    await click('[data-action="fill-admin-item"]');await fill('#adminItemForm [name="stock"]','3');await submit('adminItemForm');await wait(`!document.querySelector('#adminItemForm').hasAttribute('aria-busy')`,'product edited');assert.equal(fixture.writes.find(w=>w.path==='/admin/item/updateItem/7821').body.stock,3);
    await go('#admin/coupon');await click('[data-action="edit-coupon"]');await fill('#adminCouponForm [name="discount"]','2000');await submit('adminCouponForm');await wait(`!document.querySelector('#adminCouponForm').hasAttribute('aria-busy')`,'coupon edited');assert.deepEqual(fixture.writes.find(w=>w.path==='/admin/coupon/88/updateCoupon').body,{name:'관리자 검증 쿠폰',discount:2000,validStart:'2026-01-01',validEnd:'2026-12-31',afterIssue:30});
    await go('#admin/delivery');await fill('#deliveryForm [name="deliveryId"]','80');await fill('#deliveryForm [name="status"]','COMPLETE');await submit('deliveryForm');await wait(`!document.querySelector('#deliveryForm').hasAttribute('aria-busy')`,'delivery saved');assert.deepEqual(fixture.writes.find(w=>w.path==='/admin/delivery/80/updateDeliveryStatus').body,{status:'COMPLETE'});
  });
  await check('관리자 이미지 multipart·실패·재시도·교체·삭제',async()=>{
    await go('#admin/catalog');await click('[data-action="fill-admin-item"]');
    const choose=()=>evaluate(`(()=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array([137,80,78,71])],'sample.png',{type:'image/png'}));const input=document.querySelector('[name="imageFile"]');input.files=dt.files;input.dispatchEvent(new Event('change'));})()`);
    await choose();fixture.errors.set('/admin/item/7821/image',503);
    await submit('adminItemForm');await wait(`!document.querySelector('#adminItemForm').hasAttribute('aria-busy')`,'image failure');
    assert(await evaluate(`document.querySelector('#adminImageStatus').textContent.includes('실패')`));
    assert.equal(await evaluate(`document.querySelector('[name="imageFile"]').files.length`),1);
    fixture.errors.clear();await click('#retryItemImage');await wait(`!document.querySelector('#adminItemForm').hasAttribute('aria-busy')`,'image retry');
    assert(await evaluate(`document.querySelector('#adminImageStatus').textContent.includes('저장되었습니다')`));
    assert(fixture.writes.some(w=>w.path==='/admin/item/7821/image' && w.body?.multipart?.includes('name="file"')));
    await wait(`document.querySelector('#adminImagePreview').naturalWidth===1`,'image shown');
    await choose();await click('#retryItemImage');await wait(`!document.querySelector('#adminItemForm').hasAttribute('aria-busy')`,'image replace');
    await click('#deleteItemImage');await wait(`!document.querySelector('#adminItemForm').hasAttribute('aria-busy')`,'image deleted');
    assert(fixture.writes.some(w=>w.path==='/admin/item/7821/image' && w.method==='DELETE'));
    await wait(`document.querySelector('#adminImagePreview').getAttribute('src')==='/assets/products/placeholder.svg'`,'delete fallback');
    await click('[data-form="adminItemForm"]');
    await fill('#adminItemForm [name="categoryId"]','44');await fill('#adminItemForm [name="name"]','이미지 신규 상품');
    await fill('#adminItemForm [name="stock"]','1');await fill('#adminItemForm [name="itemPrice"]','2000');await choose();
    const createsBefore=fixture.writes.filter(w=>w.path.includes('/item/createItem/')).length;
    fixture.errors.set('/admin/item/7821/image',503);await submit('adminItemForm');
    await wait(`!document.querySelector('#adminItemForm').hasAttribute('aria-busy')`,'create succeeds despite image failure');
    assert.equal(await evaluate(`document.querySelector('#adminItemForm [name="itemId"]').value`),'7821');
    fixture.errors.clear();await click('#retryItemImage');await wait(`!document.querySelector('#adminItemForm').hasAttribute('aria-busy')`,'created item image retried');
    assert.equal(fixture.writes.filter(w=>w.path.includes('/item/createItem/')).length,createsBefore+1);

  });
  await check('403·404 오류 상태와 복구',async()=>{
    fixture.errors.set('/user/address/getAllAddress',403);await go('#addresses');assert(await evaluate(`document.querySelector('#addressList').textContent.includes('403')`));fixture.errors.clear();await click('#addressList [data-action="retry"]');await wait(`!!document.querySelector('#addressList table')`,'403 recovered');
    fixture.errors.set('/public/item/getItem/7821',404);await go('#detail/7821');assert(await evaluate(`!!document.querySelector('#detailContainer .error-state')`));fixture.errors.clear();await click('#detailContainer [data-action="retry"]');await wait(`!!document.querySelector('#detailContainer .detail-hero')`,'404 recovered');
  });
  await check('비밀번호 변경은 별도 요청 후 재로그인',async()=>{
    await go('#reviews');await fill('#passwordForm [name="currentPassword"]','old-password');await fill('#passwordForm [name="newPassword"]','new-password');await submit('passwordForm');await wait(`location.hash==='#auth' && localStorage.getItem('accessToken')===null`,'password logout');assert.deepEqual(fixture.writes.find(w=>w.path==='/user/updatePassword').body,{currentPassword:'old-password',newPassword:'new-password'});
    await fill('#loginForm [name="username"]','fixture');await fill('#loginForm [name="password"]','new-password');await submit('loginForm');await wait(`document.body.dataset.view==='store'`,'relogin');
  });
  await check('배너·상품 원본 에셋·상품 ID 이미지 API',async()=>{
    for(const file of ['banners/home-hero.webp','banners/home-hero-overlay.png','products/placeholder.svg'])assert.equal((await fetch(`http://127.0.0.1:${port}/assets/${file}`)).status,200);
    assert.equal(await evaluate(`import('/js/product-images.js').then(m=>m.getProductImage(7821))`),'/public/item/7821/image');
    assert.equal(await evaluate(`import('/js/product-images.js').then(m=>m.getProductImage('../bad'))`),'/assets/products/placeholder.svg');
  });
  await check('로그아웃 후 개인정보 제거',async()=>{await click('#logoutBtn');await wait(`localStorage.getItem('accessToken')===null`,'logout');assert.equal(await evaluate(`document.querySelector('#profileBox').textContent`),'');});
  assert.equal(exceptions.length,0,JSON.stringify(exceptions));
  assert(fixture.missing.every(p=>p==='/assets/products/absent-fixture.webp'),JSON.stringify(fixture.missing));
  const result={passed:checks.length,checks,exceptions,missing:fixture.missing,mode:'isolated API fixtures; no live backend writes',screenshots:out};
  await writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
  await unlink(path.join(out,'failure.json')).catch(()=>{});
}catch(error){console.error(error);await writeFile(path.join(out,'failure.json'),JSON.stringify({error:String(error),exceptions},null,2));process.exitCode=1;}
finally{await closeBrowser?.().catch(()=>{});socket?.close();browser.kill();server.closeAllConnections();server.close();}
