document.addEventListener('DOMContentLoaded', () => {
  // 获取DOM元素
  const excelFile = document.getElementById('excelFile');
  const importBtn = document.getElementById('importBtn');
  const startBtn = document.getElementById('startBtn');
  const pauseBtn = document.getElementById('pauseBtn');
  const clearBtn = document.getElementById('clearBtn');
  const clearLogBtn = document.getElementById('clearLogBtn');
  const taskList = document.getElementById('taskList');
  const logArea = document.getElementById('logArea');
  const randomDelay = document.getElementById('randomDelay');
  const humanLike = document.getElementById('humanLike');
  const minDelay = document.getElementById('minDelay');
  const maxDelay = document.getElementById('maxDelay');
  const taskCount = document.getElementById('taskCount');

  let tasks = [];
  let isRunning = false;
  
  // 初始化
  init();

  // 初始化函数
  async function init() {
    // 从存储加载任务和设置
    const data = await chrome.storage.local.get(['tasks', 'settings']);
    
    if (data.tasks) {
      tasks = data.tasks;
      renderTaskList();
    }
    
    if (data.settings) {
      randomDelay.checked = data.settings.randomDelay ?? true;
      humanLike.checked = data.settings.humanLike ?? true;
      minDelay.value = data.settings.minDelay ?? 1000;
      maxDelay.value = data.settings.maxDelay ?? 3000;
    }
    
    // 监听后台消息
    chrome.runtime.onMessage.addListener(handleMessage);
  }
  
  // 处理消息
  function handleMessage(message, sender, sendResponse) {
    switch (message.type) {
      case 'taskUpdate':
        updateTask(message.task);
        break;
      case 'log':
        addLog(message.text, message.level);
        break;
      case 'taskComplete':
        addLog(`任务 ${message.index + 1} 完成: ${message.status}`, 'success');
        break;
      case 'executionState':
        isRunning = message.isRunning;
        updateUIState();
        break;
    }
  }
  
  // 更新任务状态
  function updateTask(updatedTask) {
    const taskIndex = tasks.findIndex(t => t.id === updatedTask.id);
    if (taskIndex !== -1) {
      tasks[taskIndex] = {...tasks[taskIndex], ...updatedTask};
      saveTasks();
      renderTaskList();
    }
  }
  
  // 更新UI状态
  function updateUIState() {
    startBtn.disabled = isRunning || tasks.length === 0;
    pauseBtn.disabled = !isRunning;
    clearBtn.disabled = isRunning;
  }
  
  // 导入Excel文件
  importBtn.addEventListener('click', async () => {
    if (!excelFile.files.length) {
      addLog('请选择Excel文件', 'error');
      return;
    }
    
    const file = excelFile.files[0];
    
    try {
      // 动态加载xlsx库
      await loadXLSX();
      
      const data = await readFileAsArrayBuffer(file);
      const workbook = XLSX.read(data, {type: 'array'});
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const jsonData = XLSX.utils.sheet_to_json(firstSheet);
      
      if (jsonData.length === 0) {
        addLog('Excel文件中未找到数据', 'error');
        return;
      }
      
      // 创建新任务数组
      const newTasks = jsonData.map((row, index) => ({
        id: Date.now() + index, // 唯一ID
        productUrl: row['刷单链接'] || row['刷单链接'] || '',
        option1: row['购买选项1'] || '',
        option2: row['购买选项2'] || '',
        buyCount: row['购买数量'] || 1,
        recipientName: row['收件人姓名'] || '',
        phone: formatPhoneNumber(row['收件人电话'] || ''),
        address1: row['收件人地址1'] || '',
        address2: row['收件人地址2'] || '',
        postalCode: row['收件人邮编'] || '',
        customsCode: row['收件人通关码'] || '',
        username: row['买家登录名'] || row['买家登录名'] || '',
        password: row['买家登录密码'] || '',
        status: 'pending',
        orderNumber: '',
        cartInfo: '',
        error: ''
      }));
      
      // 验证URL
      const invalidTasks = newTasks.filter(task => !isValidGmarketUrl(task.productUrl));
      if (invalidTasks.length > 0) {
        addLog(`${invalidTasks.length}个任务缺少有效的Gmarket产品URL`, 'warning');
      }
      
      tasks = [...tasks, ...newTasks.filter(task => isValidGmarketUrl(task.productUrl))];
      await saveTasks();
      renderTaskList();
      addLog(`成功导入 ${newTasks.length} 条任务`, 'success');
    } catch (error) {
      addLog(`导入失败: ${error.message}`, 'error');
      console.error(error);
    }
  });
  
  // 开始执行任务
  startBtn.addEventListener('click', async () => {
    if (tasks.length === 0) {
      addLog('任务队列为空，请先导入任务', 'warning');
      return;
    }
    
    // 检查是否有任务缺少URL
    const invalidTasks = tasks.filter(task => !isValidGmarketUrl(task.productUrl));
    if (invalidTasks.length > 0) {
      addLog(`${invalidTasks.length}个任务缺少有效的Gmarket产品URL，无法执行`, 'error');
      return;
    }

    isRunning = true;
    await saveSettings();
    updateUIState();
    
    // 获取当前活动的Gmarket标签页(如果已打开)
    const gmarketTabs = await chrome.tabs.query({url: "*://*.gmarket.co.kr/*"});
    
    if (gmarketTabs.length > 0) {
      // 如果已有Gmarket标签页，激活它
      await chrome.tabs.update(gmarketTabs[0].id, {active: true});
      addLog('检测到已打开的Gmarket页面，正在使用现有标签页...', 'info');
    } else {
      // 否则打开新的Gmarket首页
      await chrome.tabs.create({url: "https://www.gmarket.co.kr", active: true});
      addLog('已打开Gmarket首页，请确保已登录账号', 'info');
    }
    
    // 开始执行任务
    chrome.runtime.sendMessage({
      action: 'startTasks', 
      tasks: tasks.filter(task => task.status === 'pending')
    });
    
    addLog('开始执行刷单任务...', 'info');
  });
  
  // 暂停任务
  pauseBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({action: 'pauseTasks'});
    addLog('已暂停任务执行', 'info');
  });
  
  // 清空队列
  clearBtn.addEventListener('click', async () => {
    if (isRunning) {
      addLog('请先停止任务执行', 'warning');
      return;
    }
    
    tasks = [];
    await saveTasks();
    renderTaskList();
    addLog('已清空任务队列', 'info');
  });
  
  // 清空日志
  clearLogBtn.addEventListener('click', () => {
    logArea.innerHTML = '';
  });
  
  // 保存设置
  randomDelay.addEventListener('change', saveSettings);
  humanLike.addEventListener('change', saveSettings);
  minDelay.addEventListener('change', saveSettings);
  maxDelay.addEventListener('change', saveSettings);
  
  // 渲染任务列表
  function renderTaskList() {
    taskList.innerHTML = '';
    taskCount.textContent = `(${tasks.length})`;
    
    if (tasks.length === 0) {
      taskList.innerHTML = '<div class="task-item">没有任务</div>';
      updateUIState();
      return;
    }
    
    tasks.forEach((task, index) => {
      const taskItem = document.createElement('div');
      taskItem.className = 'task-item';
      
      const statusMap = {
        pending: {text: '等待中', class: 'status-pending'},
        processing: {text: '执行中', class: 'status-processing'},
        success: {text: '成功', class: 'status-success'},
        failed: {text: '失败', class: 'status-failed'}
      };
      
      const status = statusMap[task.status] || {text: task.status, class: ''};
      
      taskItem.innerHTML = `
        <div>
          <strong>任务 ${index + 1}</strong> - 
          <span class="task-status ${status.class}">${status.text}</span>
          ${task.orderNumber ? `<br><small>订单: ${task.orderNumber}</small>` : ''}
          ${task.error ? `<br><small class="log-error">错误: ${task.error}</small>` : ''}
        </div>
        <div>
          ${task.option1 ? `${task.option1}` : ''}
          ${task.option2 ? ` / ${task.option2}` : ''}
          ${task.buyCount ? ` ×${task.buyCount}` : ''}
        </div>
      `;
      
      taskList.appendChild(taskItem);
    });
    
    updateUIState();
  }
  
  // 添加日志
  function addLog(text, level = 'info') {
    const logEntry = document.createElement('div');
    logEntry.className = `log-entry log-${level}`;
    
    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0];
    
    logEntry.innerHTML = `
      <span class="log-time">[${timeStr}]</span>
      <span>${text}</span>
    `;
    
    logArea.appendChild(logEntry);
    logArea.scrollTop = logArea.scrollHeight;
  }
  
  // 保存任务
  async function saveTasks() {
    await chrome.storage.local.set({tasks});
  }
  
  // 保存设置
  async function saveSettings() {
    await chrome.storage.local.set({
      settings: {
        randomDelay: randomDelay.checked,
        humanLike: humanLike.checked,
        minDelay: parseInt(minDelay.value) || 1000,
        maxDelay: parseInt(maxDelay.value) || 3000
      }
    });
  }
  
  // 辅助函数：加载XLSX库
  function loadXLSX() {
    return new Promise((resolve, reject) => {
      if (window.XLSX) {
        resolve();
        return;
      }
      
      const script = document.createElement('script');
      script.src = chrome.runtime.getURL('lib/xlsx.full.min.js');
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
  
  // 辅助函数：读取文件为ArrayBuffer
  function readFileAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
  }
  
  // 辅助函数：验证Gmarket URL
  function isValidGmarketUrl(url) {
    return url && typeof url === 'string' && url.includes('gmarket.co.kr');
  }
  
  // 辅助函数：格式化电话号码
  function formatPhoneNumber(phone) {
    if (!phone) return '';
    // 移除所有非数字字符
    const cleaned = phone.replace(/\D/g, '');
    // 韩国电话号码格式: 010-XXXX-XXXX
    if (cleaned.length === 11 && cleaned.startsWith('010')) {
      return `${cleaned.substring(0, 3)}-${cleaned.substring(3, 7)}-${cleaned.substring(7)}`;
    }
    return phone;
  }
});