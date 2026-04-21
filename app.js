// Global State
let expertsData = [];
let apiKey = localStorage.getItem('gemini_api_key') || '';
let currentUsage = 0;
const MAX_USAGE = 15;
let resetTime = 60;
let conversationHistory = JSON.parse(localStorage.getItem('expert_ai_history')) || [];

// DOM Elements
const fileInput = document.getElementById('fileInput');
const uploadBtn = document.getElementById('uploadBtn');
const chatArea = document.getElementById('chatArea');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const expertList = document.getElementById('expertList');
const currentFileName = document.getElementById('currentFileName');
const fileStatus = document.getElementById('fileStatus');
const settingsBtn = document.getElementById('settingsBtn');
const modalOverlay = document.getElementById('modalOverlay');
const apiKeyInput = document.getElementById('apiKey');
const saveKeyBtn = document.getElementById('saveKeyBtn');
const closeModalBtn = document.getElementById('closeModalBtn');
const suggestedQueries = document.querySelectorAll('.query-chip');

const logoBtn = document.getElementById('logoBtn');
const sidebar = document.getElementById('sidebar');
const resizer = document.getElementById('sidebarResizer');
const historyResizer = document.getElementById('historyResizer');
const expertCount = document.getElementById('expertCount');
const historySidebar = document.getElementById('historySidebar');
const historyList = document.getElementById('historyList');
const clearHistoryBtn = document.getElementById('clearHistoryBtn');
const saveChatBtn = document.getElementById('saveChatBtn');
const quotaModal = document.getElementById('quotaModalOverlay');
const closeQuotaBtn = document.getElementById('closeQuotaModalBtn');

// Initialization
if (apiKey) apiKeyInput.value = apiKey;
updateUsageUI();
startUsageTimer();
initResizer();
initHistoryResizer();
renderHistory();
checkInitialData();

// Event Listeners
uploadBtn.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', handleFileUpload);
sendBtn.addEventListener('click', handleSendMessage);
userInput.addEventListener('input', toggleSendButton);
userInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSendMessage();
    }
});

settingsBtn.addEventListener('click', () => modalOverlay.classList.remove('hidden'));
closeModalBtn.addEventListener('click', () => modalOverlay.classList.add('hidden'));
saveKeyBtn.addEventListener('click', saveApiKey);
logoBtn.addEventListener('click', resetApp);
clearHistoryBtn.addEventListener('click', clearHistory);
saveChatBtn.addEventListener('click', handleManualSave);
closeQuotaBtn.addEventListener('click', () => quotaModal.classList.add('hidden'));

suggestedQueries.forEach(query => {
    query.addEventListener('click', () => {
        userInput.value = query.textContent;
        toggleSendButton();
        handleSendMessage();
    });
});

// Excel Parsing Logic (Server-side)
async function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    saveCurrentToHistory(); // Save current before loading new one

    currentFileName.textContent = file.name;
    fileStatus.textContent = '서버에서 파일 분석 중...';
    fileStatus.style.color = 'var(--text-dim)';

    const formData = new FormData();
    formData.append('file', file);

    try {
        const response = await fetch('/upload', {
            method: 'POST',
            body: formData
        });

        if (!response.ok) {
            const errData = await response.json();
            throw new Error(errData.error || '서버 통신 오류');
        }

        const result = await response.json();
        expertsData = result.experts;

        expertCount.textContent = expertsData.length > 0 ? `${expertsData.length}` : '';

        if (expertsData.length > 0) {
            updateExpertUI();
            fileStatus.textContent = `${expertsData.length}명의 전문가 데이터가 로드되었습니다.`;
            fileStatus.style.color = 'var(--primary-light)';
            toggleSendButton();
        } else {
            fileStatus.textContent = '데이터를 찾을 수 없습니다. (C열: 이름, H열: 내용 확인)';
            fileStatus.style.color = '#ff4d4d';
        }
    } catch (error) {
        console.error('Upload error:', error);
        fileStatus.textContent = `오류 발생: ${error.message}`;
        fileStatus.style.color = '#ff4d4d';
    }
}

function updateExpertUI() {
    expertList.innerHTML = '';
    
    expertsData.forEach(expert => {
        const div = document.createElement('div');
        div.className = 'expert-item';
        div.innerHTML = `
            <span class="expert-name">${expert.name}</span>
            <span class="expert-role">Audio/AI Expert</span>
        `;
        div.addEventListener('click', () => handleExpertClick(expert));
        expertList.appendChild(div);
    });
}

async function handleExpertClick(expert) {
    if (!apiKey) {
        alert('Gemini API 키가 필요합니다. 설정에서 입력해주세요.');
        modalOverlay.classList.remove('hidden');
        return;
    }

    const query = `${expert.name} 전문가의 인터뷰 내용을 핵심 위주로 요약해줘.`;
    
    // Clear welcome message if first message
    if (chatArea.querySelector('.welcome-message')) {
        chatArea.innerHTML = '';
    }

    addMessage(`${expert.name} 전문가의 인사이트 요약 요청 중...`, 'user');
    
    const thinkingMsg = addThinkingIndicator();
    
    try {
        // We only provide this specific expert's data as context for the summary
        const response = await getAIResponse(query, expert);
        thinkingMsg.remove();
        addMessage(response, 'ai');
     } catch (error) {
        thinkingMsg.remove();
        handleAIError(error, '요약 도중 오류가 발생했습니다');
    }
}

// Chat Logic
async function handleSendMessage() {
    const text = userInput.value.trim();
    if (!text || (expertsData.length === 0 && text !== 'demo')) return;
    if (!apiKey) {
        alert('Gemini API 키가 필요합니다. 설정에서 입력해주세요.');
        modalOverlay.classList.remove('hidden');
        return;
    }

    // Clear welcome message if first message
    if (chatArea.querySelector('.welcome-message')) {
        chatArea.innerHTML = '';
    }

    addMessage(text, 'user');
    userInput.value = '';
    userInput.style.height = 'auto';
    toggleSendButton();

    const thinkingMsg = addThinkingIndicator();
    
    try {
        const response = await getAIResponse(text);
        thinkingMsg.remove();
        addMessage(response, 'ai');
    } catch (error) {
        thinkingMsg.remove();
        handleAIError(error, '오류가 발생했습니다');
    }
}

async function getAIResponse(query, specificExpert = null) {
    // Construct Context
    let context = "";
    if (specificExpert) {
        context = `[Expert: ${specificExpert.name}]\n${specificExpert.content}`;
    } else {
        // 대용량 데이터 처리를 위한 컨텍스트 최적화
        // 약 250,000 토큰 제한을 고려하여 최대 글자수를 약 40만 자로 제한합니다.
        let totalChars = 0;
        const MAX_CHARS = 400000; 
        
        context = expertsData
            .map(e => `[Expert: ${e.name}]\n${e.content}`)
            .filter(text => {
                if (totalChars + text.length < MAX_CHARS) {
                    totalChars += text.length;
                    return true;
                }
                return false;
            })
            .join('\n\n---\n\n');
            
        if (totalChars >= MAX_CHARS) {
            console.warn("Context truncated due to token limits");
        }
    }
    
    const systemPrompt = `너는 오디오 및 AI 기술 전문가들의 인터뷰 내용을 분석하여 인사이트를 도출하는 전문 분석가야.
사용자의 질문에 대해 다음과 같은 가이드라인을 지켜서 답변해줘:

1. **마크다운(Markdown) 형식을 적극 활용**해줘 (헤더 ###, 불렛 포인트 -, 굵게 ** 등).
2. **구조적 답변**: 서론, 본문(전문가별 인사이트), 결론(혁신 제안)의 구조를 가져가줘.
3. **가독성 최우선**: 문단 사이를 넉넉히 띄우고, 핵심 키워드는 **굵게** 표시해줘.
4. **구체적 인용**: "XX 전문가에 따르면..." 과 같이 출처를 명확히 밝혀줘.
5. **혁신적 제안**: 마지막에는 도출된 인사이트를 바탕으로 한 구체적인 **실행 아이디어**를 제안해줘.

인터뷰 데이터:
${context}
`;

    currentUsage++;
    updateUsageUI();

    const response = await fetch('/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            apiKey: apiKey.trim(),
            prompt: `${systemPrompt}\n\n사용자 요청: ${query}`
        })
    });

    const data = await response.json();
    console.log("Local AI Proxy Response:", data);
    
    if (data.error) {
        throw new Error(data.error);
    }
    
    return data.answer;
}

function handleAIError(error, defaultPrefix) {
    console.error("AI Error:", error);
    if (error.message.includes('429') || error.message.includes('Quota')) {
        quotaModal.classList.remove('hidden');
    } else {
        addMessage(`${defaultPrefix}: ${error.message}`, 'ai');
    }
}

// UI Helpers
function addMessage(text, sender) {
    const div = document.createElement('div');
    div.className = `message ${sender}`;
    
    if (sender === 'ai') {
        div.innerHTML = marked.parse(text);
    } else {
        div.textContent = text;
    }
    
    chatArea.appendChild(div);
    chatArea.scrollTop = chatArea.scrollHeight;
    return div;
}

function addThinkingIndicator() {
    const div = document.createElement('div');
    div.className = 'message ai';
    div.innerHTML = `
        <div class="thinking">
            <div class="dot"></div>
            <div class="dot"></div>
            <div class="dot"></div>
        </div>
    `;
    chatArea.appendChild(div);
    chatArea.scrollTop = chatArea.scrollHeight;
    return div;
}

function toggleSendButton() {
    sendBtn.disabled = !userInput.value.trim() || (expertsData.length === 0);
}

function saveApiKey() {
    const val = apiKeyInput.value.trim();
    if (val) {
        apiKey = val;
        localStorage.setItem('gemini_api_key', val);
        modalOverlay.classList.add('hidden');
        alert('API 키가 저장되었습니다.');
    }
}

// Auto-resize textarea
userInput.addEventListener('input', function() {
    this.style.height = 'auto';
    this.style.height = (this.scrollHeight) + 'px';
});

function updateUsageUI() {
    const bar = document.getElementById('usageBar');
    const count = document.getElementById('usageCount');
    const timer = document.getElementById('quotaReset');
    
    if (!bar || !count || !timer) return;

    const percentage = (currentUsage / MAX_USAGE) * 100;
    bar.style.width = `${Math.min(percentage, 100)}%`;
    count.textContent = `${currentUsage} / ${MAX_USAGE}`;
    timer.textContent = `${resetTime}s`;
    
    if (percentage >= 100) {
        bar.style.background = '#ef4444';
    } else {
        bar.style.background = 'linear-gradient(90deg, var(--primary-color), var(--secondary-color))';
    }
}

function startUsageTimer() {
    setInterval(() => {
        resetTime--;
        if (resetTime <= 0) {
            resetTime = 60;
            currentUsage = 0;
        }
        updateUsageUI();
    }, 1000);
}

function initResizer() {
    resizer.addEventListener('mousedown', (e) => {
        document.addEventListener('mousemove', resize);
        document.addEventListener('mouseup', stopResize);
        document.body.style.cursor = 'col-resize';
    });

    function resize(e) {
        let newWidth = e.pageX;
        if (newWidth > 250 && newWidth < 600) {
            sidebar.style.width = newWidth + 'px';
        }
    }

    function stopResize() {
        document.removeEventListener('mousemove', resize);
        document.removeEventListener('mouseup', stopResize);
        document.body.style.cursor = 'default';
    }
}

function resetApp() {
    saveCurrentToHistory(); // Save current before reset
    
    // Clear chat area
    chatArea.innerHTML = `
        <div class="empty-chat">
            <div class="empty-icon">📊</div>
            <h3>분석 준비 완료</h3>
            <p>파일을 업로드하거나 전문가를 선택하여 분석을 시작하세요.</p>
        </div>
    `;
    
    // Reset file status
    fileStatus.textContent = '파일이 업로드되지 않았습니다.';
    currentFileName.textContent = '-';
    
    // Clear expert list selection
    document.querySelectorAll('.expert-item').forEach(item => item.classList.remove('active'));
    
    console.log("App state reset");
}

async function checkInitialData() {
    try {
        const response = await fetch(`${SERVER_URL}/init`);
        const data = await response.json();
        
        if (data.status === 'success' && data.experts.length > 0) {
            expertsData = data.experts;
            updateExpertListUI(data.experts);
            currentFileName.textContent = data.fileName;
            fileStatus.textContent = `${data.experts.length}명의 전문가 데이터가 기본 로드되었습니다.`;
            fileStatus.style.color = 'var(--secondary)';
        }
    } catch (e) {
        console.log("No initial data or server offline");
    }
}

function saveCurrentToHistory() {
    const messages = [];
    const chatDivs = chatArea.querySelectorAll('.message');
    // Don't save empty chats or placeholder states
    if (chatDivs.length === 0 || chatArea.querySelector('.empty-chat') || chatArea.querySelector('.welcome-message')) return;

    chatDivs.forEach(div => {
        messages.push({
            sender: div.classList.contains('user') ? 'user' : 'ai',
            text: div.innerHTML
        });
    });

    const firstUserMsg = messages.find(m => m.sender === 'user')?.text || "전문가 분석 리포트";
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = firstUserMsg;
    const cleanTitle = tempDiv.textContent || tempDiv.innerText || "분석 리포트";
    
    const fileName = currentFileName.textContent !== '-' ? currentFileName.textContent : "문서 분석";
    const session = {
        id: Date.now(),
        title: cleanTitle.substring(0, 25) + (cleanTitle.length > 25 ? "..." : ""),
        date: new Date().toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        messages: messages,
        fileName: fileName,
        count: messages.length
    };

    // Check if the last history item is already very similar
    if (conversationHistory.length > 0 && conversationHistory[0].title === session.title) return;

    conversationHistory.unshift(session);
    if (conversationHistory.length > 30) conversationHistory.pop();
    localStorage.setItem('expert_ai_history', JSON.stringify(conversationHistory));
    renderHistory();
}

function renderHistory() {
    if (!historyList) return;
    if (conversationHistory.length === 0) {
        historyList.innerHTML = '<div class="empty-state-small">기록된 대화가 없습니다.</div>';
        return;
    }

    historyList.innerHTML = conversationHistory.map(session => `
        <div class="history-item" onclick="loadSession(${session.id})">
            <span class="history-title">${session.title}</span>
            <div class="history-meta">
                <span class="history-file">📂 ${session.fileName || '문서'}</span>
                <span class="history-count">💬 ${session.count || 0}</span>
            </div>
            <span class="history-date">${session.date}</span>
        </div>
    `).join('');
}

window.loadSession = function(id) {
    const session = conversationHistory.find(s => s.id === id);
    if (!session) return;

    chatArea.innerHTML = '';
    session.messages.forEach(msg => {
        const div = document.createElement('div');
        div.className = `message ${msg.sender}`;
        div.innerHTML = msg.text;
        chatArea.appendChild(div);
    });
    chatArea.scrollTop = chatArea.scrollHeight;
};

function handleManualSave() {
    saveCurrentToHistory();
    
    // Feedback
    const originalContent = saveChatBtn.innerHTML;
    saveChatBtn.innerHTML = '<span>✅</span> <span>저장됨</span>';
    saveChatBtn.style.borderColor = 'var(--secondary)';
    
    setTimeout(() => {
        saveChatBtn.innerHTML = originalContent;
        saveChatBtn.style.borderColor = 'rgba(139, 92, 246, 0.3)';
    }, 2000);
}

function initHistoryResizer() {
    historyResizer.addEventListener('mousedown', (e) => {
        document.addEventListener('mousemove', resizeHistory);
        document.addEventListener('mouseup', stopResizeHistory);
        document.body.style.cursor = 'col-resize';
    });

    function resizeHistory(e) {
        let newWidth = window.innerWidth - e.pageX;
        if (newWidth > 200 && newWidth < 500) {
            historySidebar.style.width = newWidth + 'px';
        }
    }

    function stopResizeHistory() {
        document.removeEventListener('mousemove', resizeHistory);
        document.removeEventListener('mouseup', stopResizeHistory);
        document.body.style.cursor = 'default';
    }
}

function clearHistory() {
    if (confirm('모든 대화 기록을 삭제하시겠습니까?')) {
        conversationHistory = [];
        localStorage.removeItem('expert_ai_history');
        renderHistory();
    }
}
