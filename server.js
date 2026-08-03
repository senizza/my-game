const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');

const app = express();

// CORS ကို အပြည့်အဝ ဖွင့်ထားမယ် (အွန်လိုင်းအတွက်)
app.use(cors({
  origin: "*",
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type"],
  credentials: true
}));

// static files (ဂိမ်း HTML, CSS, JS) ကို public ဖိုဒါကနေ ပြန်ပို့ပေးမယ်
app.use(express.static(path.join(__dirname, 'public')));

// အခြေခံ route ကို ထပ်ထည့်မယ် (404 ကာကွယ်ဖို့)
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
    credentials: true,
    transports: ['websocket', 'polling'] // WebSocket ကို အဓိကထား
  },
  allowEIO3: true // Socket.io v3 နဲ့ နောက်ပြန်လိုက်ဖက်အောင်
});

// Room အချက်အလက်တွေ သိမ်းမယ်
const rooms = {};

io.on('connection', (socket) => {
  console.log('✅ ကစားသမား ချိတ်ဆက်လာသည်:', socket.id);
  console.log('📡 ချိတ်ဆက်ထားသူဦးရေ:', io.engine.clientsCount);

  // Room ထဲဝင်ရန်
  socket.on('joinRoom', ({ roomId }) => {
    console.log(`🔑 ${socket.id} က room ${roomId} ထဲဝင်ချင်သည်`);
    
    // roomId မရှိသေးရင် အသစ်ဖန်တီးမယ်
    if (!rooms[roomId]) {
      rooms[roomId] = {
        players: [],
        board: Array(9).fill(null),
        currentPlayer: 'X',
        gameActive: false,
        winner: null
      };
      console.log(`📂 Room ${roomId} အသစ်ဖန်တီးပြီး`);
    }

    const room = rooms[roomId];
    
    // ကစားသမား နှစ်ယောက်ပဲ လက်ခံမယ်
    if (room.players.length >= 2) {
      console.log(`❌ Room ${roomId} ပြည့်နေပါပြီ`);
      socket.emit('error', 'အခန်းပြည့်နေပါပြီ။');
      return;
    }

    // role သတ်မှတ် (ပထမဆုံးဝင်သူက X, ဒုတိယက O)
    const playerRole = room.players.length === 0 ? 'X' : 'O';
    room.players.push({ id: socket.id, role: playerRole });
    console.log(`👤 ${socket.id} က ${playerRole} အဖြစ် သတ်မှတ်ခံရသည်`);

    socket.join(roomId);
    socket.emit('roleAssigned', playerRole);
    console.log(`✅ ${socket.id} က room ${roomId} ထဲဝင်ပြီး`);
    
    // အခန်းထဲက အားလုံးကို အခြေအနေ ပို့မယ်
    io.to(roomId).emit('roomStatus', {
      players: room.players.map(p => p.role),
      board: room.board,
      currentPlayer: room.currentPlayer,
      gameActive: room.gameActive,
      winner: room.winner,
      playerCount: room.players.length
    });

    // ကစားသမား ၂ ယောက်ပြည့်ရင် ဂိမ်းစမယ်
    if (room.players.length === 2) {
      room.gameActive = true;
      console.log(`🎮 Room ${roomId} ဂိမ်းစတင်ပါပြီ!`);
      io.to(roomId).emit('gameStart', {
        board: room.board,
        currentPlayer: room.currentPlayer
      });
    }
  });

  // ဂိမ်းလှုပ်ရှားမှု
  socket.on('makeMove', ({ roomId, index }) => {
    console.log(`🎯 ${socket.id} က room ${roomId} မှာ ${index} ကိုနှိပ်သည်`);
    const room = rooms[roomId];
    if (!room) {
      console.log(`❌ Room ${roomId} မတွေ့ပါ`);
      return;
    }

    // ဂိမ်းမှန်ကန်မှု စစ်ဆေး
    if (!room.gameActive) {
      console.log(`⛔ Room ${roomId} ဂိမ်းမစတင်သေးပါ`);
      return;
    }
    if (room.board[index] !== null) {
      console.log(`⛔ ${index} နေရာက သိမ်းထားပြီးသား`);
      return;
    }
    
    // ဘယ်သူ့အလှည့်လဲ စစ်
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.role !== room.currentPlayer) {
      console.log(`⛔ ${socket.id} က သူ့အလှည့်မဟုတ်ပါ`);
      return;
    }

    // လှုပ်ရှားမှု လုပ်ဆောင်
    room.board[index] = room.currentPlayer;
    console.log(`✅ ${socket.id} က ${room.currentPlayer} ကို ${index} မှာသိမ်းသည်`);
    
    // အနိုင်/သရေ စစ်ဆေး
    const winner = checkWinner(room.board);
    if (winner) {
      room.gameActive = false;
      room.winner = winner;
      console.log(`🏆 ${winner} အနိုင်ရပါသည်!`);
      io.to(roomId).emit('gameOver', { winner, board: room.board });
    } else if (room.board.every(cell => cell !== null)) {
      room.gameActive = false;
      room.winner = 'draw';
      console.log(`🤝 သရေကျပါသည်။`);
      io.to(roomId).emit('gameOver', { winner: 'draw', board: room.board });
    } else {
      // အလှည့်ပြောင်း
      room.currentPlayer = room.currentPlayer === 'X' ? 'O' : 'X';
      console.log(`🔄 အလှည့်ကို ${room.currentPlayer} သို့ပြောင်းသည်`);
      io.to(roomId).emit('moveMade', {
        board: room.board,
        currentPlayer: room.currentPlayer
      });
    }
  });

  // ဂိမ်းပြန်စရန်
  socket.on('resetGame', ({ roomId }) => {
    console.log(`🔄 ${socket.id} က room ${roomId} ဂိမ်းကိုပြန်စသည်`);
    const room = rooms[roomId];
    if (!room) return;
    
    room.board = Array(9).fill(null);
    room.currentPlayer = 'X';
    room.gameActive = true;
    room.winner = null;
    
    io.to(roomId).emit('gameReset', {
      board: room.board,
      currentPlayer: room.currentPlayer
    });
    console.log(`✅ Room ${roomId} ဂိမ်းပြန်စပါပြီ`);
  });

  // အခန်းထဲကထွက်ခြင်း
  socket.on('disconnect', () => {
    console.log(`❌ ${socket.id} ချိတ်ဆက်မှုပြတ်တောက်သွားသည်`);
    for (const roomId in rooms) {
      const room = rooms[roomId];
      const playerIndex = room.players.findIndex(p => p.id === socket.id);
      if (playerIndex !== -1) {
        const role = room.players[playerIndex].role;
        room.players.splice(playerIndex, 1);
        console.log(`👋 ${role} က room ${roomId} မှထွက်သွားသည်`);
        io.to(roomId).emit('playerLeft', room.players.map(p => p.role));
        if (room.players.length === 0) {
          delete rooms[roomId];
          console.log(`🗑️ Room ${roomId} ကိုဖျက်လိုက်ပါပြီ`);
        }
        break;
      }
    }
  });
});

// အနိုင်စစ်ဆေးသည့် function
function checkWinner(board) {
  const winPatterns = [
    [0,1,2], [3,4,5], [6,7,8],
    [0,3,6], [1,4,7], [2,5,8],
    [0,4,8], [2,4,6]
  ];
  for (let pattern of winPatterns) {
    const [a,b,c] = pattern;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  return null;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 ဆာဗာ running on port ${PORT}`);
  console.log(`📡 WebSocket ကို /socket.io/ မှာ နားထောင်နေသည်`);
});
