/*
 * =====================================================================
 * ParkSmart — Controle de Vaga Inteligente com Arduino Uno (Firmware/Backend)
 * =====================================================================
 * 
 * Lógica dos LEDs:
 *  - VERDE: Vaga Livre (sem carro e sem reserva)
 *  - AZUL:  Vaga Reservada (aguardando a chegada do veículo)
 *  - VERMELHO: Vaga Ocupada (carro estacionado na vaga)
 * 
 * Sensor Recomendado:
 *  - Sensor Ultrassônico HC-SR04 (preciso, imune à cor do veículo e luz ambiente)
 *
 * Conexões no Arduino Uno:
 *  - HC-SR04 VCC   -> 5V
 *  - HC-SR04 GND   -> GND
 *  - HC-SR04 TRIG  -> Pino Digital 9
 *  - HC-SR04 ECHO  -> Pino Digital 10
 *  
 *  - LED Verde     -> Pino Digital 5 (com resistor 220 ohms)
 *  - LED Azul      -> Pino Digital 3 (com resistor 220 ohms)
 *  - LED Vermelho  -> Pino Digital 6 (com resistor 220 ohms)
 *    (Se usar LED RGB Cátodo Comum: GND no terra e pinos 5, 3, 6 nos canais R, G, B)
 * =====================================================================
 */

// --- CONFIGURAÇÃO DOS PINOS ---
const int PIN_TRIG = 9;
const int PIN_ECHO = 10;

const int PIN_LED_RED   = 6;
const int PIN_LED_GREEN = 5;
const int PIN_LED_BLUE  = 3;

// Configure se seu LED RGB é Cátodo Comum (true) ou Ânodo Comum (false)
// Se estiver usando 3 LEDs separados individuais, deixe true.
const bool COMMON_CATHODE = true;

// Distância máxima (em centímetros) para considerar que o carro está estacionado
// Em maquetes normalmente usa-se entre 5 cm e 15 cm.
const int DISTANCIA_DETECCAO_CM = 10; 

// Estados possíveis da vaga
enum EstadoVaga {
  LIVRE,
  RESERVADA,
  OCUPADA
};

EstadoVaga estadoAtual = LIVRE;
bool reservaAtiva = false;
bool carroPresente = false;

// Controle de tempo para leituras e debounce
unsigned long ultimoTempoLeitura = 0;
const unsigned long INTERVALO_LEITURA = 150; // ms entre leituras do sensor

// Debounce para evitar falso positivo na detecção
int contagemDeteccoes = 0;
const int LEITURAS_CONFIRMACAO = 3;

void setup() {
  Serial.begin(9600);
  
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  
  pinMode(PIN_LED_RED, OUTPUT);
  pinMode(PIN_LED_GREEN, OUTPUT);
  pinMode(PIN_LED_BLUE, OUTPUT);
  
  digitalWrite(PIN_TRIG, LOW);
  
  atualizarLeds();
  
  // Envia status inicial para o sistema
  Serial.println("INIT:OK");
  enviarStatusParaWeb();
}

void loop() {
  // 1. Processar comandos vindos da interface Web ou Servidor Backend (Serial USB)
  verificarComandosSerial();
  
  // 2. Efetuar leitura periódica do sensor ultrassônico
  if (millis() - ultimoTempoLeitura >= INTERVALO_LEITURA) {
    ultimoTempoLeitura = millis();
    verificarSensorPresenca();
  }
}

// Mede a distância usando o sensor HC-SR04
long medirDistanciaCm() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  
  long duracao = pulseIn(PIN_ECHO, HIGH, 30000); // timeout de 30ms (~5 metros)
  if (duracao == 0) return 999; // Sem retorno ou fora de alcance
  
  // Velocidade do som ~340 m/s => duracao / 29.1 / 2
  long distancia = duracao / 58; 
  return distancia;
}

void verificarSensorPresenca() {
  long dist = medirDistanciaCm();
  
  bool detectadoNestaLeitura = (dist > 0 && dist <= DISTANCIA_DETECCAO_CM);
  
  if (detectadoNestaLeitura) {
    if (contagemDeteccoes < LEITURAS_CONFIRMACAO) contagemDeteccoes++;
  } else {
    if (contagemDeteccoes > 0) contagemDeteccoes--;
  }
  
  bool novoCarroPresente = (contagemDeteccoes >= LEITURAS_CONFIRMACAO);
  
  if (novoCarroPresente != carroPresente) {
    carroPresente = novoCarroPresente;
    
    if (carroPresente) {
      // Carro acabou de estacionar
      Serial.println("EVENT:CAR_ARRIVED");
    } else {
      // Carro acabou de sair
      Serial.println("EVENT:CAR_LEFT");
    }
    
    atualizarLogicaEstado();
  }
}

void atualizarLogicaEstado() {
  EstadoVaga estadoAnterior = estadoAtual;
  
  if (carroPresente) {
    // Se o carro está fisicamente na vaga, ela está OCUPADA (mesmo se estava reservada)
    estadoAtual = OCUPADA;
  } else if (reservaAtiva) {
    // Sem carro físico, mas com reserva confirmada pelo site
    estadoAtual = RESERVADA;
  } else {
    // Sem carro e sem reserva ativa
    estadoAtual = LIVRE;
  }
  
  if (estadoAtual != estadoAnterior) {
    atualizarLeds();
    enviarStatusParaWeb();
  }
}

void acionarLeds(bool r, bool g, bool b) {
  if (!COMMON_CATHODE) {
    r = !r;
    g = !g;
    b = !b;
  }
  digitalWrite(PIN_LED_RED,   r ? HIGH : LOW);
  digitalWrite(PIN_LED_GREEN, g ? HIGH : LOW);
  digitalWrite(PIN_LED_BLUE,  b ? HIGH : LOW);
}

void atualizarLeds() {
  switch (estadoAtual) {
    case LIVRE:
      // Apenas VERDE aceso
      acionarLeds(false, true, false);
      break;
      
    case RESERVADA:
      // Apenas AZUL aceso
      acionarLeds(false, false, true);
      break;
      
    case OCUPADA:
      // Apenas VERMELHO aceso
      acionarLeds(true, false, false);
      break;
  }
}

void enviarStatusParaWeb() {
  switch (estadoAtual) {
    case LIVRE:
      Serial.println("STATUS:FREE");
      break;
    case RESERVADA:
      Serial.println("STATUS:RESERVED");
      break;
    case OCUPADA:
      Serial.println("STATUS:OCCUPIED");
      break;
  }
}

// Interpreta comandos recebidos via Serial
void verificarComandosSerial() {
  while (Serial.available() > 0) {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();
    
    if (cmd == "RESERVE" || cmd == "CMD:RESERVE") {
      reservaAtiva = true;
      atualizarLogicaEstado();
      Serial.println("ACK:RESERVE_OK");
    } 
    else if (cmd == "CANCEL" || cmd == "CMD:CANCEL" || cmd == "FREE") {
      reservaAtiva = false;
      atualizarLogicaEstado();
      Serial.println("ACK:CANCEL_OK");
    }
    else if (cmd == "GET_STATUS" || cmd == "CMD:STATUS") {
      enviarStatusParaWeb();
    }
    else if (cmd.startsWith("PING")) {
      Serial.println("PONG");
    }
  }
}
