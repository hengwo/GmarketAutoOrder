// 页面类型检测

function detectPageType() {
  const url = window.location.href;

  if (url.includes('item.gmarket.co.kr/Item')) {
    return 'product';
  }
  else if (url.includes('script.gmarket.co.kr/fnp/cdls.html')) {
    return 'product';
  }
	else if (url.includes('item.gmarket.co.kr/syncService.htm')) {
    return 'product';
  } else if (url.includes('signinssl.gmarket.co.kr/Login/Login')) {
    return 'login';
  } else if (url.includes('checkout.gmarket.co.kr/ko/pc/checkout')) {
    return 'checkout';
  } else if (url.includes('checkout.gmarket.co.kr/ko/pc/complete')) {
    return 'complete';
  } else if (url.includes('my.gmarket.co.kr/ko/pc/list/all')) {
    return 'orderList';
  }
  alert(url);
  return 'other';
}

// 监听来自后台的消息
chrome.runtime.onMessage.addListener(async (message, sender, sendResponse) => {

  if (message.action === 'executeOrder') {
    try {
      const result = await executeOrder(message.task, message.settings, message.taskIndex);
      chrome.runtime.sendMessage({
        action: 'taskComplete',
        success: true,
        orderNumber: result.orderNumber,
        cartInfo: result.cartInfo,
        taskIndex: message.taskIndex
      });
    } catch (error) {
		/*
      chrome.runtime.sendMessage({
        action: 'taskComplete',
        success: false,
        error: error.message,
        taskIndex: message.taskIndex
      });
	  */
    }
  }
});

// 执行订单主函数
// 修改executeOrder函数
async function executeOrder(task, settings, taskIndex) {
  const pageType = detectPageType();

  try {
    let result;
    switch (pageType) {
      case 'product':
        await handleProductPage(task, settings);
        await waitForPageChange();
        result = await executeOrder(task, settings, taskIndex);
		alert(result);
        break;
        
      case 'login':
        await handleLoginPage(task, settings);
        await waitForPageChange();
        result = await executeOrder(task, settings, taskIndex);
        break;
        
      case 'checkout':
        await handleCheckoutPage(task, settings);
        await waitForPageChange();
        result = await executeOrder(task, settings, taskIndex);
        break;
        
      case 'complete':
        result = await handleCompletePage(settings);
        break;
        
      case 'orderList':
        result = await handleOrderListPage(settings);
        break;
      case 'other':
        //result = await executeOrder(task, settings, taskIndex);
        break;  
      default:
        throw new Error(`不支持的页面类型: ${window.location.href}`);
    }

alert(result);
    // 只有确认所有步骤完成后才通知关闭标签页
    if (result && result.orderNumber) {
      chrome.runtime.sendMessage({
        action: 'taskComplete',
        success: true,
        orderNumber: '',
        cartInfo: '',
        taskIndex: taskIndex,
        closeTab: true // 明确指示可以关闭标签页
      });
    }
    
    return result;
  } catch (error) {
    console.error('执行订单失败:', error);
    alert(error);
    // 任务失败时也通知关闭标签页
    chrome.runtime.sendMessage({
      action: 'taskComplete',
      success: false,
      error: error.message,
      taskIndex: taskIndex,
      closeTab: true
    });
    
    throw error;
  }
}
// 处理产品页面
async function handleProductPage(task, settings) {

  // 1. 等待页面加载完成
  await waitForElement("div#itemcase_basic", 10000);
  // 2. 选择产品选项
  if (task.option1) {
    await selectOption('optOrderComb_0', task.option1, settings);
    await logToConsole('选择选项1');
    if (task.option2) {
      await selectOption('optOrderComb_1', task.option2, settings);
	  await logToConsole('选择选项2');
    }
  }
 

   await sleep(3000); // 等待10秒
  
  // 3. 选择产品数量
  await setQuantity(task.buyCount, settings);
  await sleep(1000); // 等待10秒
  await Confirm();
  // 4. 点击下单结算
  await clickElement('#coreInsOrderBtn', settings);
  await sleep(1000); // 等待10秒
  await Confirm();
  
  await logToConsole('已点击购买按钮，等待页面跳转...');
  
}

// 处理登录页面
async function handleLoginPage(task, settings) {
  await logToConsole('处理登录页面...');
  
  await waitForElement('#typeMemberInputId', 5000);
  
  // 输入用户名
  await setInputValue('#typeMemberInputId', task.username, settings);
  
  // 输入密码
  await setInputValue('#typeMemberInputPassword', task.password, settings);
  
  // 点击登录
  await clickElement('#btn_memberLogin', settings);
  
  await logToConsole('已提交登录表单，等待登录完成...');
}

// 处理结算页面
async function handleCheckoutPage(task, settings) {
  await logToConsole('处理结算页面...');
  
  // 1. 填写买家信息
  await fillBuyerInfo(task, settings);
  
  // 2. 填写收件信息
  await fillShippingInfo(task, settings);
  
  // 3. 选择支付方式
  await selectPaymentMethod(settings);
  
  // 4. 提交订单
  await submitOrder(settings);
  
  await logToConsole('已提交订单，等待完成页面...');
}

// 处理完成页面
// 修改handleCompletePage函数
async function handleCompletePage(settings) {
  await logToConsole('处理完成页面...');
  
  await waitForElement('button.button__copy.sprite__checkout--after', 15000);
  
  // 获取购物车信息
  const cartInfo = await getCartInfo();
  
  // 点击查看订单详情
  const viewOrderBtn = [...document.querySelectorAll('button.button')]
    .find(btn => btn.textContent.includes('주문내역 보기'));
  
  if (viewOrderBtn) {
    await humanClick(viewOrderBtn, settings);
    await waitForElement('button.button-copy span.text__value', 10000);
  }
  
  // 获取订单号
  const orderNumber = await getOrderNumber();
  
  // 确认订单号获取成功后再返回
  if (!orderNumber) {
    throw new Error('未能获取订单号');
  }
  
  return { orderNumber, cartInfo };
}


// 处理订单列表页面
async function handleOrderListPage(settings) {
  await logToConsole('处理订单列表页面...');
  
  await waitForElement('button.button-copy span.text__value', 10000);
  
  // 获取订单号
  const orderNumber = await getOrderNumber();
  
  return { orderNumber, cartInfo: '' };
}

// 填写买家信息
async function fillBuyerInfo(task, settings) {
  await waitForElement('#xo_id_buyer_name', 5000);
  
  await setInputValue('#xo_id_buyer_name', task.recipientName, settings);
  await setInputValue('#xo_id_buyer_phone_number', task.phone, settings);
}

// 填写收件信息
async function fillShippingInfo(task, settings) {
  // 打开地址簿
  await clickElement('#xo_id_open_address_book', settings);
  
  // 等待地址簿加载
  await waitForElement('button.delivery-address__button--new', 5000);
  
  // 点击新建地址
  await clickElement('button.delivery-address__button--new', settings);
  
  // 等待表单加载
  await waitForElement('#reciverName', 5000);
  
  // 填写收件人信息
  await setInputValue('#reciverName', task.recipientName, settings);
  await setInputValue('#hpNo', task.phone, settings);
  
  // 显示隐藏字段
  const afterSearch = document.getElementById('afterSearch');
  if (afterSearch) afterSearch.style.display = 'block';
  
  // 填写地址
  await setInputValue('#frontAddress', task.address1, settings);
  await setInputValue('#zipCode', task.postalCode, settings);
  await setInputValue('#backAddress', task.address2, settings);
  
  await randomDelay(settings);
  
  // 保存地址
  await clickElement('button.add-address__button.button__confirm', settings);
  
  // 等待地址保存
  await waitForElement('button.delivery-address__button.button__select', 5000);
  
  // 选择地址
  await clickElement('button.delivery-address__button.button__select', settings);
  
  // 确认选择
  await clickElement('button.button__confirm', settings);
  
  // 填写通关码
  await setInputValue('#non_user_pw', task.customsCode, settings);
  
  // 提交
  await clickElement('#btnSubmit', settings);
}

// 选择支付方式
async function selectPaymentMethod(settings) {
  // 选择虚拟账户支付
  const virtualAccountLabel = document.querySelector("label[for='pay_chk_VirtualAccount']");
  if (virtualAccountLabel) {
    await humanClick(virtualAccountLabel, settings);
  }
  
  // 选择第一个支付方式
  const firstPayment = document.querySelector("ul.pay_lst_chk > li:nth-child(1) > a");
  if (firstPayment) {
    await humanClick(firstPayment, settings);
  }
  
  // 选择银行
  const bankDropdown = document.getElementById('xo_id_refund_account_bank');
  if (bankDropdown) {
    bankDropdown.value = '020'; // 우리은행
    const event = new Event('change', { bubbles: true });
    bankDropdown.dispatchEvent(event);
  }
  
  // 填写账户信息
  await setInputValue('#xo_id_refund_account_number', '1002158217452', settings);
  await setInputValue('#xo_id_refund_account_owner_name', 'GUOZHUOLU', settings);
  
  await randomDelay(settings);
  
  // 确认账户信息
  await clickElement('#xo_id_refund_account_confirm_button', settings);
  
  // 处理弹窗
  await randomDelay(settings, 1000);
  if (window.confirm) {
    window.confirm = () => true; // 自动接受确认
  }
  
  // 提交支付
  await clickElement('button.button__total-price', settings);
}

// 提交订单
async function submitOrder(settings) {
  // 等待订单提交
  await waitForElement('button.button__copy.sprite__checkout--after', 15000);
}

// 获取购物车信息
async function getCartInfo() {
  const cartElement = document.querySelector('button.button__copy.sprite__checkout--after');
  return cartElement ? cartElement.textContent.trim() : '';
}

// 获取订单号
async function getOrderNumber() {
  const orderNumberElement = document.querySelector('button.button-copy span.text__value');
  return orderNumberElement ? orderNumberElement.textContent.trim() : '';
}

// 选择产品选项
async function selectOption(containerId, optionText, settings) {
  const container = document.querySelector(`div#${containerId}`);
  if (!container) {
    throw new Error(`未找到选项容器: ${containerId}`);
  }
  
  // 点击下拉按钮
  const dropdownBtn = container.querySelector('button.select-item_option');
  if (!dropdownBtn) {
    throw new Error('未找到下拉按钮');
  }
  
  await humanClick(dropdownBtn, settings);
  
  // 等待选项列表出现
  await waitForElement('ul.select-itemoption-list', 5000);
  
  // 查找匹配的选项
  const options = document.querySelectorAll('ul.select-itemoption-list a');
  let found = false;
  
  for (const option of options) {
    if (option.textContent.includes(optionText)) {
      await humanClick(option, settings);
      found = true;
      break;
    }
  }
  
  if (!found) {
    throw new Error(`未找到选项: ${optionText}`);
  }
  
  await randomDelay(settings);
}

// 设置产品数量
async function setQuantity(count, settings) {
  const qtyInput = document.querySelector("input.num[title='수량']");
  if (!qtyInput) {
    throw new Error('未找到数量输入框');
  }
  
  qtyInput.value = '';
  await randomDelay(settings, 300);
  
  // 模拟键盘输入
  for (const char of count.toString()) {
    qtyInput.value += char;
    await randomDelay(settings, 100);
  }
  
  // 触发输入事件
  const event = new Event('input', { bubbles: true });
  qtyInput.dispatchEvent(event);
  
  await randomDelay(settings);
}

// 点击元素
async function clickElement(selector, settings) {
  const element = document.querySelector(selector);
  if (!element) {
    throw new Error(`未找到元素: ${selector}`);
  }
  
  await humanClick(element, settings);
  await randomDelay(settings);
}

// 模拟人类点击
async function humanClick(element, settings) {
  if (settings.humanLike) {
    // 模拟人类移动鼠标
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    
    // 创建鼠标移动事件
    const moveEvent = new MouseEvent('mousemove', {
      view: window,
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y
    });
    
    document.dispatchEvent(moveEvent);
    await randomDelay(settings, 500);
  }
  
  element.click();
}

// 设置输入框值
async function setInputValue(selector, value, settings) {
  const input = document.querySelector(selector);
  if (!input) {
    throw new Error(`未找到输入框: ${selector}`);
  }
  
  input.value = '';
  await randomDelay(settings, 300);
  
  // 模拟键盘输入
  if (value) {
    for (const char of value.toString()) {
      input.value += char;
      await randomDelay(settings, 100);
    }
    
    // 触发输入事件
    const event = new Event('input', { bubbles: true });
    input.dispatchEvent(event);
  }
  
  await randomDelay(settings);
}

// 等待元素出现
async function waitForElement(selector, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const startTime = Date.now();
    
    const check = () => {
      const element = document.querySelector(selector);
      if (element) {
        resolve(element);
      } else if (Date.now() - startTime > timeout) {
        reject(new Error(`等待元素超时: ${selector}`));
      } else {
        setTimeout(check, 500);
      }
    };
    
    check();
  });
}

// 等待页面跳转
async function waitForPageChange() {
  const currentUrl = window.location.href;
  return new Promise((resolve) => {
    const check = () => {
      if (window.location.href !== currentUrl) {
        resolve();
      } else {
        setTimeout(check, 500);
      }
    };
    check();
  });
}

// 随机延迟
async function randomDelay(settings, min = null, max = null) {
  if (!settings.randomDelay) {
    return;
  }
  
  const minDelay = min ?? settings.minDelay ?? 1000;
  const maxDelay = max ?? settings.maxDelay ?? 3000;
  
  const delay = settings.humanLike 
    ? Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay
    : minDelay;
  
  return new Promise(resolve => setTimeout(resolve, delay));
}

// 控制台日志
async function logToConsole(message) {
  console.log(`[Gmarket自动刷单] ${message}`);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function Confirm()
{
	if (window.confirm) {
    window.confirm = () => true; // 自动接受确认
  }
}