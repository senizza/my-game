const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors({
  origin: "*",
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type"],
  credentials: true
}));
app.use(express.static(path.join(__dirname, 'public')));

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
    transports: ['websocket', 'polling']
  },
  allowEIO3: true
});

// Room အချက်အလက်တွေ သိမ်းမယ်
const rooms = {};

io.on('connection', (socket) => {
  console.log('✅ ကစားသမား ချိတ်ဆက်လာသည်:', socket.id);

  // Room ထဲဝင်ရန် (အမည်ပါ)
  socket.on('joinRoom', ({ roomId, playerName }) => {
    console.log(`🔑 ${socket.id} (${playerName}) က room ${roomId} ထဲဝင်ချင်သည်`);
    
    if (!rooms[roomId]) {
      rooms[roomId] = {
        players: [],
        board: Array(9).fill(null),
        currentPlayer: 'X',
        gameActive: false,
        winner: null,
        scores: {} // အမည်နဲ့ ရမှတ်သိမ်းမယ်
      };
    }

    const room = rooms[roomId];
    
    if (room.players.length >= 2) {
      socket.emit('error', 'အခန်းပြည့်နေပါပြီ။');
      return;
    }

    // အမည်တူရှိလား စစ်ဆေးမယ်
    if (room.players.some(p => p.name === playerName)) {
      socket.emit('error', 'ဒီအမည်ကို တစ်ယောက်ယောက်က သုံးနေပါပြီ။');
      return;
    }

    const playerRole = room.players.length === 0 ? 'X' : 'O';
    const newPlayer = { id: socket.id, name: playerName, role: playerRole };
    room.players.push(newPlayer);
    
    // ရမှတ်စတင်သတ်မှတ်
    if (!room.scores[playerName]) {
      room.scores[playerName] = { wins: 0, losses: 0, draws: 0 };
    }

    socket.join(roomId);
    socket.emit('roleAssigned', { role: playerRole, name: playerName });
    
    // အခန်းထဲက အားလုံးကို အခြေအနေ ပို့မယ်
    io.to(roomId).emit('roomStatus', {
      players: room.players.map(p => ({ name: p.name, role: p.role })),
      board: room.board,
      currentPlayer: room.currentPlayer,
      gameActive: room.gameActive,
      winner: room.winner,
      scores: room.scores,
      playerCount: room.players.length
    });

    if (room.players.length === 2) {
      room.gameActive = true;
      io.to(roomId).emit('gameStart', {
        board: room.board,
        currentPlayer: room.currentPlayer,
        players: room.players.map(p => ({ name: p.name, role: p.role }))
      });
    }
  });

  // ဂိမ်းလှုပ်ရှားမှု
  socket.on('makeMove', ({ roomId, index }) => {
    const room = rooms[roomId];
    if (!room) return;
    if (!room.gameActive) return;
    if (room.board[index] !== null) return;
    
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.role !== room.currentPlayer) return;

    room.board[index] = room.currentPlayer;
    
    const winner = checkWinner(room.board);
    if (winner) {
      room.gameActive = false;
      room.winner = winner;
      
      // ရမှတ်တွက်မယ်
      const winnerName = room.players.find(p => p.role === winner)?.name;
      const loserName = room.players.find(p => p.role !== winner)?.name;
      if (winnerName && loserName) {
        room.scores[winnerName].wins += 1;
        room.scores[loserName].losses += 1;
      }
      
      io.to(roomId).emit('gameOver', { 
        winner, 
        board: room.board,
        scores: room.scores,
        winnerName,
        loserName
      });
    } else if (room.board.every(cell => cell !== null)) {
      room.gameActive = false;
      room.winner = 'draw';
      
      // သရေအတွက်တိုးမယ်
      room.players.forEach(p => {
        room.scores[p.name].draws += 1;
      });
      
      io.to(roomId).emit('gameOver', { 
        winner: 'draw', 
        board: room.board,
        scores: room.scores
      });
    } else {
      room.currentPlayer = room.currentPlayer === 'X' ? 'O' : 'X';
      io.to(roomId).emit('moveMade', {
        board: room.board,
        currentPlayer: room.currentPlayer
      });
    }
  });

  // ဂိမ်းပြန်စရန်
  socket.on('resetGame', ({ roomId }) => {
    const room = rooms[roomId];
    if (!room) return;
    
    room.board = Array(9).fill(null);
    room.currentPlayer = 'X';
    room.gameActive = true;
    room.winner = null;
    
    io.to(roomId).emit('gameReset', {
      board: room.board,
      currentPlayer: room.currentPlayer,
      scores: room.scores
    });
  });

  socket.on('disconnect', () => {
    for (const roomId in rooms) {
      const room = rooms[roomId];
      const playerIndex = room.players.findIndex(p => p.id === socket.id);
      if (playerIndex !== -1) {
        const player = room.players[playerIndex];
        room.players.splice(playerIndex, 1);
        io.to(roomId).emit('playerLeft', {
          players: room.players.map(p => ({ name: p.name, role: p.role })),
          scores: room.scores
        });
        if (room.players.length === 0) {
          delete rooms[roomId];
        }
        break;
      }
    }
  });
});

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
});
