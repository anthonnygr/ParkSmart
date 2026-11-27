/**
 * ParkSmart — Servidor Backend Node.js
 * 
 * Funcionalidades:
 *  1. Servidor HTTP Express servindo a pasta frontend estática
 *  2. API REST (/api/status, /api/reserve)
 *  3. Conexão Serial com o Arduino Uno via USB
 *  4. WebSocket Server para atualização em tempo real para múltiplos clientes
 */

const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { WebSocketServer } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;
const SERIAL_PORT_NAME = process.env.SERIAL_PORT || 'COM3'; // Altere para a porta do seu Arduino

app.use(cors());
app.use(express.json());

// Serve o frontend estático
app.use(express.static(path.join(__dirname, '../../frontend')));

// Estado da vaga controlada pelo Arduino
let vagaArduino = {
  id: 1,
  status: 'free', // 'free', 'res', 'busy'
  sensorDistanceCm: null,
  ultimaAtualizacao: new Date()
};

// Transmissão de eventos para todos os navegadores conectados via WebSocket
function broadcast(data) {
  const payload = JSON.stringify(data);
  wss.clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(payload);
    }
  });
}

// Inicialização opcional da porta Serial (caso biblioteca 'serialport' esteja instalada)
let portSerial = null;
try {
  const { SerialPort } = require('serialport');
  const { ReadlineParser } = require('@serialport/parser-readline');

  portSerial = new SerialPort({
    path: SERIAL_PORT_NAME,
    baudRate: 9600,
    autoOpen: false
  });

  portSerial.open((err) => {
    if (err) {
      console.warn(`[Backend] Porta serial ${SERIAL_PORT_NAME} não conectada ainda (${err.message}).`);
      console.warn(`[Backend] Você também pode conectar direto pelo navegador com Web Serial na página!`);
    } else {
      console.log(`[Backend] Conectado ao Arduino na porta ${SERIAL_PORT_NAME}`);
    }
  });

  const parser = portSerial.pipe(new ReadlineParser({ delimiter: '\n' }));
  parser.on('data', line => {
    const msg = line.trim();
    console.log('[Arduino -> Backend]:', msg);

    if (msg.includes('STATUS:OCCUPIED') || msg.includes('EVENT:CAR_ARRIVED')) {
      vagaArduino.status = 'busy';
      vagaArduino.ultimaAtualizacao = new Date();
      broadcast({ type: 'SPOT_UPDATE', spot: vagaArduino });
    } else if (msg.includes('STATUS:FREE') || msg.includes('EVENT:CAR_LEFT')) {
      vagaArduino.status = 'free';
      vagaArduino.ultimaAtualizacao = new Date();
      broadcast({ type: 'SPOT_UPDATE', spot: vagaArduino });
    } else if (msg.includes('STATUS:RESERVED')) {
      vagaArduino.status = 'res';
      vagaArduino.ultimaAtualizacao = new Date();
      broadcast({ type: 'SPOT_UPDATE', spot: vagaArduino });
    }
  });
} catch (e) {
  console.log('[Backend] SerialPort local em modo standalone/simulado.');
}

// Enviar comando para o Arduino
function sendToArduino(cmd) {
  if (portSerial && portSerial.isOpen) {
    portSerial.write(cmd + '\n');
    console.log('[Backend -> Arduino]:', cmd);
  }
}

// --- ROTAS DA API REST ---

// Obter status atual das vagas
app.get('/api/status', (req, res) => {
  res.json({ success: true, spot: vagaArduino });
});

// Efetuar reserva de vaga
app.post('/api/reserve', (req, res) => {
  const { spotId, name, plate, time } = req.body;

  if (Number(spotId) === 1) {
    vagaArduino.status = 'res';
    vagaArduino.ultimaAtualizacao = new Date();
    sendToArduino('CMD:RESERVE');
    broadcast({ type: 'SPOT_UPDATE', spot: vagaArduino, reservation: { name, plate, time } });
  }

  res.json({
    success: true,
    message: `Vaga V0${spotId} reservada com sucesso para ${plate}.`,
    spot: vagaArduino
  });
});

// WebSocket Connection Handler
wss.on('connection', ws => {
  console.log('[WebSocket] Cliente conectado.');
  ws.send(JSON.stringify({ type: 'INIT', spot: vagaArduino }));
});

server.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`🚗 ParkSmart Backend rodando na porta ${PORT}`);
  console.log(`👉 Acesse a aplicação em: http://localhost:${PORT}`);
  console.log(`=======================================================`);
});
