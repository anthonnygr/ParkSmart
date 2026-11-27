/**
 * ParkSmart — Módulo de Comunicação Web Serial com Arduino Uno
 * 
 * Este módulo isola toda a comunicação via porta serial USB do navegador
 * com o microcontrolador Arduino Uno.
 */

const ArduinoSerial = (() => {
  let serialPort = null;
  let serialWriter = null;
  let serialReader = null;
  let isConnected = false;

  // Ouvintes de eventos
  let messageListeners = [];
  let statusListeners = [];

  function onStatusChange(callback) {
    if (typeof callback === 'function') statusListeners.push(callback);
  }

  function onMessage(callback) {
    if (typeof callback === 'function') messageListeners.push(callback);
  }

  function notifyStatus(connected) {
    isConnected = connected;
    statusListeners.forEach(cb => cb(connected));
  }

  function notifyMessage(message) {
    messageListeners.forEach(cb => cb(message));
  }

  async function connect() {
    if (!('serial' in navigator)) {
      throw new Error('A Web Serial API não é suportada por este navegador. Use o Google Chrome, Microsoft Edge ou Opera.');
    }

    if (isConnected) {
      await disconnect();
      return;
    }

    try {
      serialPort = await navigator.serial.requestPort();
      await serialPort.open({ baudRate: 9600 });

      const textEncoder = new TextEncoderStream();
      textEncoder.readable.pipeTo(serialPort.writable);
      serialWriter = textEncoder.writable.getWriter();

      notifyStatus(true);

      // Inicia escuta contínua de mensagens recebidas
      readLoop();

      // Solicita status inicial ao Arduino
      send('CMD:STATUS');
    } catch (err) {
      console.error('[Serial] Erro ao conectar:', err);
      notifyStatus(false);
      throw err;
    }
  }

  async function disconnect() {
    if (serialReader) {
      try { await serialReader.cancel(); } catch (e) { }
    }
    if (serialWriter) {
      try { await serialWriter.close(); } catch (e) { }
    }
    if (serialPort) {
      try { await serialPort.close(); } catch (e) { }
    }
    serialPort = null;
    serialWriter = null;
    serialReader = null;
    notifyStatus(false);
  }

  async function send(message) {
    if (!serialWriter || !isConnected) return;
    try {
      await serialWriter.write(message + '\n');
      console.log('[Serial -> Arduino]:', message);
    } catch (err) {
      console.error('[Serial] Erro ao enviar comando:', err);
    }
  }

  async function readLoop() {
    const textDecoder = new TextDecoderStream();
    serialPort.readable.pipeTo(textDecoder.writable);
    serialReader = textDecoder.readable.getReader();

    let buffer = '';
    try {
      while (true) {
        const { value, done } = await serialReader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop(); // Mantém pedaço incompleto da linha

        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed) {
            console.log('[Arduino -> Serial]:', trimmed);
            notifyMessage(trimmed);
          }
        }
      }
    } catch (err) {
      console.warn('[Serial] Conexão encerrada:', err);
    } finally {
      if (serialReader) serialReader.releaseLock();
      notifyStatus(false);
    }
  }

  return {
    connect,
    disconnect,
    send,
    onStatusChange,
    onMessage,
    get isConnected() { return isConnected; }
  };
})();
