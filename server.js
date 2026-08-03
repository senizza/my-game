const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
// static files (ဂိမ်း HTML, CSS, JS) ကို public ဖိုဒါကနေ ပြန်ပို့ပေးမယ်
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Room အချက်အလက်တွေ သိမ်းမယ်
const rooms = {};

io.on('connection', (socket) => {
  console.log('ကစားသမား ချိတ်ဆက်လာသည်:', socket.id);

  // Room ထဲဝင်ရန်
  socket.on('joinRoom', ({ roomId, role }) => {
    // roomId မရှိသေးရင် အသစ်ဖန်တီးမယ်
    if (!rooms[roomId]) {
      rooms[roomId] = {
        players: [],
        board: Array(9).fill(null),
        currentPlayer: 'X',
        gameActive: false, // ကစားသမား ၂ ယောက်ပြည့်မှ စမယ်
        winner: null
      };
    }

    const room = rooms[roomId];
    
    // ကစားသမား နှစ်ယောက်ပဲ လက်ခံမယ်
    if (room.players.length >= 2) {
      socket.emit('error', 'အခန်းပြည့်နေပါပြီ။');
      return;
    }

    // role သတ်မှတ် (ပထမဆုံးဝင်သူက X, ဒုတိယက O)
    const playerRole = room.players.length === 0 ? 'X' : 'O';
    room.players.push({ id: socket.id, role: playerRole });

    socket.join(roomId);
    socket.emit('roleAssigned', playerRole);
    
    // အခန်းထဲက အားလုံးကို အခြေအနေ ပို့မယ်
    io.to(roomId).emit('roomStatus', {
      players: room.players.map(p => p.role),
      board: room.board,
      currentPlayer: room.currentPlayer,
      gameActive: room.gameActive,
      winner: room.winner
    });

    // ကစားသမား ၂ ယောက်ပြည့်ရင် ဂိမ်းစမယ်
    if (room.players.length === 2) {
      room.gameActive = true;
      io.to(roomId).emit('gameStart', {
        board: room.board,
        currentPlayer: room.currentPlayer
      });
    }
  });

  // ဂိမ်းလှုပ်ရှားမှု
  socket.on('makeMove', ({ roomId, index }) => {
    const room = rooms[roomId];
    if (!room) return;

    // ဂိမ်းမှန်ကန်မှု စစ်ဆေး
    if (!room.gameActive) return;
    if (room.board[index] !== null) return;
    
    // ဘယ်သူ့အလှည့်လဲ စစ်
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.role !== room.currentPlayer) return;

    // လှုပ်ရှားမှု လုပ်ဆောင်
    room.board[index] = room.currentPlayer;
    
    // အနိုင်/သရေ စစ်ဆေး
    const winner = checkWinner(room.board);
    if (winner) {
      room.gameActive = false;
      room.winner = winner;
      io.to(roomId).emit('gameOver', { winner, board: room.board });
    } else if (room.board.every(cell => cell !== null)) {
      room.gameActive = false;
      room.winner = 'draw';
      io.to(roomId).emit('gameOver', { winner: 'draw', board: room.board });
    } else {
      // အလှည့်ပြောင်း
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
      currentPlayer: room.currentPlayer
    });
  });

  // အခန်းထဲကထွက်ခြင်း
  socket.on('disconnect', () => {
    for (const roomId in rooms) {
      const room = rooms[roomId];
      const playerIndex = room.players.findIndex(p => p.id === socket.id);
      if (playerIndex !== -1) {
        room.players.splice(playerIndex, 1);
        io.to(roomId).emit('playerLeft', room.players.map(p => p.role));
        if (room.players.length === 0) {
          delete rooms[roomId];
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
  console.log(`ဆာဗာ running on port ${PORT}`);
});