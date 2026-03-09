const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

const onlineUsers = new Map();

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function ensureDataFile() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify({ users: [], messages: [] }, null, 2),
      'utf8'
    );
  }
}

function readData() {
  ensureDataFile();
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function normalizeLogin(login) {
  return String(login || '').trim().toLowerCase();
}

function normalizePassword(password) {
  return String(password || '').trim();
}

function getRoomId(userA, userB) {
  return [normalizeLogin(userA), normalizeLogin(userB)].sort().join('__');
}

function getUserRoom(login) {
  return `user_${normalizeLogin(login)}`;
}

function addOnlineUser(login, socketId) {
  const cleanLogin = normalizeLogin(login);
  if (!cleanLogin) return;

  if (!onlineUsers.has(cleanLogin)) {
    onlineUsers.set(cleanLogin, new Set());
  }

  onlineUsers.get(cleanLogin).add(socketId);
}

function removeOnlineUser(socketId) {
  for (const [login, sockets] of onlineUsers.entries()) {
    if (sockets.has(socketId)) {
      sockets.delete(socketId);

      if (sockets.size === 0) {
        onlineUsers.delete(login);
      }

      break;
    }
  }
}

app.post('/api/register', (req, res) => {
  const login = normalizeLogin(req.body.login);
  const password = normalizePassword(req.body.password);

  if (!login || login.length < 3) {
    return res.status(400).json({ error: 'Логин должен быть не короче 3 символов' });
  }

  if (!password || password.length < 4) {
    return res.status(400).json({ error: 'Пароль должен быть не короче 4 символов' });
  }

  const data = readData();
  const exists = data.users.find(user => user.login === login);

  if (exists) {
    return res.status(400).json({ error: 'Пользователь с таким логином уже существует' });
  }

  const newUser = {
    id: Date.now().toString(),
    login,
    password,
    createdAt: new Date().toISOString()
  };

  data.users.push(newUser);
  writeData(data);

  res.json({
    message: 'Регистрация успешна',
    user: {
      id: newUser.id,
      login: newUser.login,
      createdAt: newUser.createdAt
    }
  });
});

app.post('/api/login', (req, res) => {
  const login = normalizeLogin(req.body.login);
  const password = normalizePassword(req.body.password);

  if (!login || !password) {
    return res.status(400).json({ error: 'Введите логин и пароль' });
  }

  const data = readData();
  const user = data.users.find(item => item.login === login);

  if (!user) {
    return res.status(404).json({ error: 'Пользователь не найден' });
  }

  if (user.password !== password) {
    return res.status(401).json({ error: 'Неверный пароль' });
  }

  res.json({
    message: 'Вход выполнен',
    user: {
      id: user.id,
      login: user.login,
      createdAt: user.createdAt
    }
  });
});

app.get('/api/search', (req, res) => {
  const query = normalizeLogin(req.query.q || '');
  const currentUser = normalizeLogin(req.query.currentUser || '');

  const data = readData();

  let users = data.users
    .filter(user => user.login !== currentUser)
    .map(user => ({
      id: user.id,
      login: user.login,
      createdAt: user.createdAt
    }));

  if (query) {
    users = users.filter(user => user.login.includes(query));
  }

  res.json({ users: users.slice(0, 20) });
});

app.get('/api/chats/:login', (req, res) => {
  const currentLogin = normalizeLogin(req.params.login);
  const data = readData();

  const relatedMessages = data.messages.filter(
    msg => msg.from === currentLogin || msg.to === currentLogin
  );

  const map = new Map();

  for (const msg of relatedMessages) {
    const otherUser = msg.from === currentLogin ? msg.to : msg.from;
    const existing = map.get(otherUser);

    if (!existing || new Date(msg.createdAt) > new Date(existing.createdAt)) {
      map.set(otherUser, {
        login: otherUser,
        text: msg.text,
        createdAt: msg.createdAt,
        isOnline: onlineUsers.has(otherUser)
      });
    }
  }

  const chats = Array.from(map.values()).sort(
    (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  );

  res.json({ chats });
});

app.get('/api/messages', (req, res) => {
  const user1 = normalizeLogin(req.query.user1);
  const user2 = normalizeLogin(req.query.user2);

  if (!user1 || !user2) {
    return res.status(400).json({ error: 'Не указаны пользователи' });
  }

  const data = readData();
  const roomId = getRoomId(user1, user2);
  const messages = data.messages.filter(msg => msg.roomId === roomId);

  res.json({ messages });
});

io.on('connection', socket => {
  socket.on('register_socket', ({ login }) => {
    const cleanLogin = normalizeLogin(login);
    if (!cleanLogin) return;

    socket.data.login = cleanLogin;
    socket.join(getUserRoom(cleanLogin));
    addOnlineUser(cleanLogin, socket.id);

    io.emit('presence_updated');
  });

  socket.on('join_room', ({ userA, userB }) => {
    socket.join(getRoomId(userA, userB));
  });

  socket.on('leave_room', ({ userA, userB }) => {
    socket.leave(getRoomId(userA, userB));
  });

  socket.on('send_message', payload => {
    const from = normalizeLogin(payload.from);
    const to = normalizeLogin(payload.to);
    const text = String(payload.text || '').trim();

    if (!from || !to || !text) return;

    const message = {
      id: Date.now().toString(),
      roomId: getRoomId(from, to),
      from,
      to,
      text,
      createdAt: new Date().toISOString()
    };

    const data = readData();
    data.messages.push(message);
    writeData(data);

    io.to(message.roomId).emit('new_message', message);
    io.to(getUserRoom(from)).emit('chat_list_updated', message);
    io.to(getUserRoom(to)).emit('chat_list_updated', message);
  });

  socket.on('disconnect', () => {
    removeOnlineUser(socket.id);
    io.emit('presence_updated');
  });
});

server.listen(PORT, () => {
  console.log(`Server started: http://localhost:${PORT}`);
});