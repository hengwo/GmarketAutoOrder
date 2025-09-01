// 后台任务处理器
let currentTaskIndex = -1;
let tasks = [];
let isRunning = false;
let settings = {
  randomDelay: true,
  humanLike: true,
  minDelay: 1000,
  maxDelay: 3000
};
let activeTabId = null;

// 初始化
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(['settings'], (data) => {
    if (data.settings) {
      settings = data.settings;
    }
  });
});

// 监听消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'startTasks':
      startTasks(message.tasks);
      break;
      
    case 'pauseTasks':
      pauseTasks();
      break;
      
    case 'taskComplete':
      handleTaskComplete(message);
      break;
      
    case 'getSettings':
      sendResponse(settings);
      break;
      
    case 'log':
      forwardLog(message.text, message.level);
      break;
  }
});

// 开始任务
async function startTasks(newTasks) {
  if (isRunning) return;
  
  const data = await chrome.storage.local.get(['tasks', 'settings']);
  tasks = data.tasks || [];
  settings = data.settings || settings;
  
  isRunning = true;
  currentTaskIndex = 0;
  
  // 通知弹出窗口更新状态
  chrome.runtime.sendMessage({
    type: 'executionState',
    isRunning: true
  });
  
  log('开始执行任务队列', 'info');
  executeNextTask();
}

// 暂停任务
function pauseTasks() {
  if (!isRunning) return;
  
  isRunning = false;
  
  // 通知弹出窗口更新状态
  chrome.runtime.sendMessage({
    type: 'executionState',
    isRunning: false
  });
  
  log('任务已暂停', 'info');
}
// 修改executeNextTask函数
async function executeNextTask() {
  if (currentTaskIndex >= tasks.length || !isRunning) {
    isRunning = false;
    chrome.runtime.sendMessage({
      type: 'executionState',
      isRunning: false
    });
    log('所有任务已完成', 'info');
    return;
  }

  const task = tasks[currentTaskIndex];
  await updateTaskStatus(currentTaskIndex, 'processing');

  log(`开始执行任务 ${currentTaskIndex + 1}: ${task.productUrl}`, 'info');

  try {
    // 创建新标签页（不再复用标签页）
    const tab = await chrome.tabs.create({ 
      url: task.productUrl, 
      active: true 
    });
    activeTabId = tab.id;

    // 等待页面加载
    await new Promise(resolve => setTimeout(resolve, 3000));

    // 注入内容脚本
    await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      files: ['content.js']
    });

    // 发送任务数据
    await chrome.tabs.sendMessage(activeTabId, {
      action: 'executeOrder',
      task: task,
      settings: settings,
      taskIndex: currentTaskIndex
    });

    // 不再在这里关闭标签页，由content.js在任务完成后通知关闭

  } catch (error) {
    log(`任务 ${currentTaskIndex + 1} 执行失败: ${error.message}`, 'error');
    await updateTaskStatus(currentTaskIndex, 'failed', { error: error.message });
    
    // 关闭失败的标签页
    if (activeTabId) {
      try {
        //await chrome.tabs.remove(activeTabId);
      } catch (e) {
        console.error('关闭标签页失败:', e);
      }
      activeTabId = null;
    }
    
    currentTaskIndex++;
    executeNextTask();
  }
}

// 修改handleTaskComplete函数
async function handleTaskComplete(message) {
  if (message.success) {
    await updateTaskStatus(message.taskIndex, 'success', {
      orderNumber: message.orderNumber,
      cartInfo: message.cartInfo
    });
    log(`任务 ${message.taskIndex + 1} 完成: 订单 ${message.orderNumber}`, 'success');
  } else {
    await updateTaskStatus(message.taskIndex, 'failed', {
      error: message.error
    });
    log(`任务 ${message.taskIndex + 1} 失败: ${message.error}`, 'error');
  }

  // 只有在收到关闭指令时才关闭标签页
  if (message.closeTab && activeTabId) {
    try {
      //await chrome.tabs.remove(activeTabId);
      //activeTabId = null;
    } catch (error) {
      console.error('关闭标签页失败:', error);
    }
  }

  currentTaskIndex++;
  executeNextTask();
}

// 更新任务状态
async function updateTaskStatus(index, status, extra = {}) {
  if (index >= tasks.length) return;
  
  tasks[index] = {
    ...tasks[index],
    status,
    ...extra
  };
  
  // 保存更新
  await chrome.storage.local.set({tasks});
  
  // 通知弹出窗口
  chrome.runtime.sendMessage({
    type: 'taskUpdate',
    task: tasks[index]
  });
}

// 记录日志
function log(text, level = 'info') {
  chrome.runtime.sendMessage({
    type: 'log',
    text,
    level
  });
}

// 转发日志
function forwardLog(text, level) {
  chrome.runtime.sendMessage({
    type: 'log',
    text,
    level
  });
}