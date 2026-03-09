const socket = io();

const authScreen = document.getElementById('auth');
const appScreen = document.getElementById('app');

const loginInput = document.getElementById('loginInput');
const passwordInput = document.getElementById('passwordInput');
const registerBtn = document.getElementById('registerBtn');
const loginBtn = document.getElementById('loginBtn');
const logoutBtn = document.getElementById('logoutBtn');

const meSpan = document.getElementById('me');
const searchInput = document.getElementById('searchInput');
const searchBtn = document.getElementById('searchBtn');
const searchResults = document.getElementById('searchResults');
const chatList = document.getElementById('chatList');

const chatHeader = document.getElementById('chatHeader');
const messagesBox = document.getElementById('messages');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');

let currentUser = localStorage.getItem('messenger_login') || '';
let currentChatUser = '';

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

async function apiPost(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  return res.json();
}

async function registerUser() {
  const login = loginInput.value.trim().toLowerCase();
  const password = passwordInput.value.trim();

  if (!login || !password) {
    return alert('Введите логин и пароль');
  }

  const data = await apiPost('/api/register', { login, password });

  if (data.error) {
    return alert(data.error);
  }

  currentUser = data.user.login;
  localStorage.setItem('messenger_login', currentUser);
  openApp();
}

async function loginUser() {
  const login = loginInput.value.trim().toLowerCase();
  const password = passwordInput.value.trim();

  if (!login || !password) {
    return alert('Введите логин и пароль');
  }

  const data = await apiPost('/api/login', { login, password });

  if (data.error) {
    return alert(data.error);
  }

  currentUser = data.user.login;
  localStorage.setItem('messenger_login', currentUser);
  openApp();
}

function registerSocket() {
  if (!currentUser) return;
  socket.emit('register_socket', { login: currentUser });
}

function openApp() {
  authScreen.classList.add('hidden');
  appScreen.classList.remove('hidden');

  meSpan.textContent = currentUser;

  registerSocket();
  loadChats();
  searchUsers('');
}

function logout() {
  if (currentUser && currentChatUser) {
    socket.emit('leave_room', {
      userA: currentUser,
      userB: currentChatUser
    });
  }

  localStorage.removeItem('messenger_login');

  currentUser = '';
  currentChatUser = '';

  loginInput.value = '';
  passwordInput.value = '';
  searchInput.value = '';
  messageInput.value = '';

  searchResults.innerHTML = '';
  chatList.innerHTML = '';
  messagesBox.innerHTML = '';
  chatHeader.textContent = 'Выбери пользователя';
  meSpan.textContent = '';

  appScreen.classList.add('hidden');
  authScreen.classList.remove('hidden');

  socket.disconnect();
  socket.connect();
}

async function searchUsers(query) {
  if (!currentUser) return;

  const res = await fetch(
    `/api/search?q=${encodeURIComponent(query)}&currentUser=${encodeURIComponent(currentUser)}`
  );

  const data = await res.json();

  searchResults.innerHTML = '';

  data.users.forEach(user => {
    const div = document.createElement('div');
    div.className = 'user-item';
    div.textContent = user.login;
    div.onclick = () => openChat(user.login);
    searchResults.appendChild(div);
  });
}

async function loadChats() {
  if (!currentUser) return;

  const res = await fetch(`/api/chats/${encodeURIComponent(currentUser)}`);
  const data = await res.json();

  chatList.innerHTML = '';

  data.chats.forEach(chat => {
    const div = document.createElement('div');
    div.className = 'chat-item';
    div.innerHTML = `
      <strong>${escapeHtml(chat.login)}</strong><br>
      <small>${escapeHtml(chat.text)}</small>
      <div class="${chat.isOnline ? 'status-online' : 'status-offline'}">
        ${chat.isOnline ? 'online' : 'offline'}
      </div>
    `;
    div.onclick = () => openChat(chat.login);
    chatList.appendChild(div);
  });
}

async function openChat(userLogin) {
  if (currentUser && currentChatUser && currentChatUser !== userLogin) {
    socket.emit('leave_room', {
      userA: currentUser,
      userB: currentChatUser
    });
  }

  currentChatUser = userLogin;
  chatHeader.textContent = `Чат с ${userLogin}`;
  messagesBox.innerHTML = '';

  socket.emit('join_room', {
    userA: currentUser,
    userB: currentChatUser
  });

  const res = await fetch(
    `/api/messages?user1=${encodeURIComponent(currentUser)}&user2=${encodeURIComponent(currentChatUser)}`
  );

  const data = await res.json();

  messagesBox.innerHTML = '';
  data.messages.forEach(renderMessage);
  scrollToBottom();
}

function renderMessage(msg) {
  const div = document.createElement('div');
  div.className = `message ${msg.from === currentUser ? 'me' : 'other'}`;
  div.innerHTML = `
    <div>${escapeHtml(msg.text)}</div>
    <small>${new Date(msg.createdAt).toLocaleString()}</small>
  `;
  messagesBox.appendChild(div);
}

function scrollToBottom() {
  messagesBox.scrollTop = messagesBox.scrollHeight;
}

function sendMessage() {
  const text = messageInput.value.trim();

  if (!text) return;
  if (!currentChatUser) return alert('Сначала выбери чат');

  socket.emit('send_message', {
    from: currentUser,
    to: currentChatUser,
    text
  });

  messageInput.value = '';
}

socket.on('new_message', msg => {
  const isMyCurrentChat =
    (msg.from === currentUser && msg.to === currentChatUser) ||
    (msg.from === currentChatUser && msg.to === currentUser);

  if (isMyCurrentChat) {
    renderMessage(msg);
    scrollToBottom();
  }
});

socket.on('chat_list_updated', () => {
  loadChats();
});

socket.on('presence_updated', () => {
  loadChats();
});

registerBtn.addEventListener('click', registerUser);
loginBtn.addEventListener('click', loginUser);
logoutBtn.addEventListener('click', logout);

searchBtn.addEventListener('click', () => {
  searchUsers(searchInput.value.trim());
});

sendBtn.addEventListener('click', sendMessage);

messageInput.addEventListener('keypress', e => {
  if (e.key === 'Enter') sendMessage();
});

searchInput.addEventListener('keypress', e => {
  if (e.key === 'Enter') searchUsers(searchInput.value.trim());
});

passwordInput.addEventListener('keypress', e => {
  if (e.key === 'Enter') loginUser();
});

if (currentUser) {
  openApp();
}