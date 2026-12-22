import { DisplayProfile, DisplaySettings } from "../types";
import { BLE_NUS_RX_UUID, BLE_NUS_SERVICE_UUID, BLE_NUS_TX_UUID } from "./bleService";

export function generateEsp32Firmware(profile: DisplayProfile, settings: DisplaySettings): string {
  const isOled = profile.monochrome;
  const displayLib = isOled
    ? `#include <U8g2lib.h>\n#include <Wire.h>`
    : `#include <TFT_eSPI.h>\n#include <SPI.h>`;

  const displayDecl = isOled
    ? `U8G2_SH1106_128X64_NONAME_F_HW_I2C u8g2(U8G2_R0, /* reset=*/ U8X8_PIN_NONE);`
    : `TFT_eSPI tft = TFT_eSPI();`;

  const displayInit = isOled
    ? `  u8g2.begin();\n  u8g2.enableUTF8Print();\n  u8g2.setFont(u8g2_font_wqy12_t_gb2312);`
    : `  tft.init();\n  tft.setRotation(${profile.width > profile.height ? 1 : 0});\n  tft.fillScreen(TFT_BLACK);\n  tft.setTextWrap(true, false);`;

  const renderFn = isOled
    ? `void renderTeleprompter() {
  u8g2.clearBuffer();
  u8g2.setContrast((uint8_t)map(brightness, 10, 100, 30, 255));
  if (mirrorX) u8g2.setFlipMode(1);

  if (lineCount == 0) {
    u8g2.setCursor(4, 24);
    u8g2.print("CueLink OLED Ready");
    u8g2.setCursor(4, 44);
    u8g2.print("Waiting BLE script...");
  } else {
    int baseY = 18 + (int)roundf(currentScrollY * 0.28f);
    for (int i = 0; i < lineCount; i++) {
      int y = baseY + (i - currentIdx) * 18;
      if (y < -4 || y > 72) continue;
      u8g2.setCursor(2, y);
      if (i == currentIdx) u8g2.print("> ");
      u8g2.print(lines[i].substring(0, 16));
    }
    if (showProgress) {
      int w = map((currentIdx + 1) * 100 / max(1, lineCount), 0, 100, 0, 128);
      u8g2.drawBox(0, 61, w, 3);
    }
  }
  u8g2.sendBuffer();
}`
    : `void renderTeleprompter() {
  tft.fillScreen(TFT_BLACK);
  int screenW = tft.width();
  int screenH = tft.height();

  // Optional guide line in upper third for camera lens alignment
  if (showGuideLine) {
    int guideY = screenH / 3;
    tft.drawFastHLine(0, guideY, screenW, 0x7BE0);
  }

  if (lineCount == 0) {
    tft.setTextColor(TFT_WHITE, TFT_BLACK);
    tft.drawCentreString("CueLink ESP32 Ready", screenW / 2, screenH / 2 - 20, 4);
    tft.setTextColor(0xFD20, TFT_BLACK);
    tft.drawCentreString("Waiting BLE script...", screenW / 2, screenH / 2 + 18, 2);
    return;
  }

  int lineH = max(28, fontSize + 10);
  int anchorY = (screenH / 3) + (int)roundf(currentOffsetY) + (int)roundf(currentScrollY);
  for (int i = 0; i < lineCount; i++) {
    int y = anchorY + i * lineH;
    if (y < -lineH || y > screenH + 4) continue;
    uint16_t color = (i == currentIdx)
      ? (emphasis[i] == 1 ? 0xFD20 : TFT_WHITE)
      : 0x7BEF;
    tft.setTextColor(color, TFT_BLACK);
    tft.setCursor(16, y);
    tft.print(lines[i]);
  }

  if (showProgress) {
    int barW = map((currentIdx + 1) * 100 / max(1, lineCount), 0, 100, 0, screenW);
    tft.fillRect(0, screenH - 5, barW, 5, 0xFD20);
  }
}`;

  return `/**
 * CueLink ESP32 BLE Teleprompter Firmware (Smooth Damped Scrolling)
 * Display Profile : ${profile.name} (${profile.resolution}, ${profile.driverChip})
 * Mirror X / Y    : ${settings.mirrorX ? "ON" : "OFF"} / ${settings.mirrorY ? "ON" : "OFF"}
 *
 * Dependencies (Arduino Library Manager):
 * - ArduinoJson (v7+)
 * - NimBLE-Arduino (v1.4+)
 * - ${isOled ? "U8g2" : "TFT_eSPI (configure User_Setup.h for " + profile.driverChip + ")"}
 */

#include <Arduino.h>
#include <ArduinoJson.h>
#include <NimBLEDevice.h>
${displayLib}

#define SERVICE_UUID "${BLE_NUS_SERVICE_UUID}"
#define RX_CHAR_UUID "${BLE_NUS_RX_UUID}"
#define TX_CHAR_UUID "${BLE_NUS_TX_UUID}"

#define MAX_LINES 120

${displayDecl}

String lines[MAX_LINES];
uint8_t emphasis[MAX_LINES];
int lineCount = 0;
int currentIdx = 0;
bool isPlaying = false;
float playSpeed = 1.0f;
int fontSize = ${settings.fontSize};
int brightness = ${settings.brightness};
bool mirrorX = ${settings.mirrorX ? "true" : "false"};
bool mirrorY = ${settings.mirrorY ? "true" : "false"};
bool showGuideLine = ${settings.showGuideLine ? "true" : "false"};
bool showProgress = ${settings.showProgressBar ? "true" : "false"};

// Smooth exponential easing targets (prevents jumpy subtitle movement)
float targetOffsetY = ${Math.round(settings.subtitleOffsetY)}.0f;
float currentOffsetY = ${Math.round(settings.subtitleOffsetY)}.0f;
float targetScrollY = 0.0f;
float currentScrollY = 0.0f;
unsigned long lastRenderMs = 0;
bool needsRender = true;

String rxBuffer = "";
NimBLECharacteristic* txChar = nullptr;
bool deviceConnected = false;

${renderFn}

void updateTargets() {
  int lineH = max(28, fontSize + 10);
  targetScrollY = -((float)currentIdx * (float)lineH);
  needsRender = true;
}

void handlePacket(const String& jsonLine) {
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, jsonLine);
  if (err) return;

  const char* type = doc["t"] | "";
  if (strcmp(type, "begin") == 0) {
    lineCount = 0;
    currentIdx = 0;
    updateTargets();
  } else if (strcmp(type, "ln") == 0) {
    int idx = doc["i"] | -1;
    if (idx >= 0 && idx < MAX_LINES) {
      lines[idx] = String(doc["s"] | "");
      emphasis[idx] = doc["e"] | 0;
      if (idx + 1 > lineCount) lineCount = idx + 1;
    }
  } else if (strcmp(type, "end") == 0) {
    updateTargets();
    if (txChar && deviceConnected) {
      String ack = "{\\"ack\\":\\"script\\",\\"n\\":" + String(lineCount) + "}\\n";
      txChar->setValue(ack.c_str());
      txChar->notify();
    }
  } else if (strcmp(type, "cfg") == 0) {
    fontSize = doc["fs"] | fontSize;
    brightness = doc["br"] | brightness;
    mirrorX = (doc["mx"] | 0) == 1;
    mirrorY = (doc["my"] | 0) == 1;
    showGuideLine = (doc["gl"] | 1) == 1;
    showProgress = (doc["pb"] | 1) == 1;
    if (doc["yo"].is<int>()) {
      targetOffsetY = (float)(doc["yo"].as<int>());
    }
    updateTargets();
  } else if (strcmp(type, "c") == 0) {
    isPlaying = (doc["p"] | 0) == 1;
    int nextIdx = doc["i"] | currentIdx;
    playSpeed = doc["v"] | playSpeed;
    float progress = doc["r"] | 0.0f;
    if (doc["yo"].is<int>()) {
      targetOffsetY = (float)(doc["yo"].as<int>());
    }
    if (nextIdx >= 0 && nextIdx < lineCount) {
      currentIdx = nextIdx;
      int lineH = max(28, fontSize + 10);
      targetScrollY = -(((float)currentIdx + progress * 0.65f) * (float)lineH);
    }
    needsRender = true;
  }
}

class ServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* pServer) override {
    deviceConnected = true;
  }
  void onDisconnect(NimBLEServer* pServer) override {
    deviceConnected = false;
    NimBLEDevice::startAdvertising();
  }
};

class RxCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* pCharacteristic) override {
    std::string value = pCharacteristic->getValue();
    for (char ch : value) {
      if (ch == '\\n') {
        handlePacket(rxBuffer);
        rxBuffer = "";
      } else {
        rxBuffer += ch;
      }
    }
  }
};

void setup() {
  Serial.begin(115200);
${displayInit}
  renderTeleprompter();

  NimBLEDevice::init("CueLink-ESP32");
  NimBLEDevice::setMTU(185);

  NimBLEServer* server = NimBLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());

  NimBLEService* service = server->createService(SERVICE_UUID);
  txChar = service->createCharacteristic(TX_CHAR_UUID, NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic* rxChar = service->createCharacteristic(
    RX_CHAR_UUID,
    NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR
  );
  rxChar->setCallbacks(new RxCallbacks());

  service->start();
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->start();

  Serial.println("CueLink ESP32 BLE advertising started.");
}

void loop() {
  unsigned long now = millis();
  // ~50 FPS damped smoothing so manual Y drag & line jumps glide smoothly
  if (now - lastRenderMs >= 20) {
    float dyOff = targetOffsetY - currentOffsetY;
    float dyScr = targetScrollY - currentScrollY;
    bool moving = (fabsf(dyOff) > 0.35f) || (fabsf(dyScr) > 0.35f);
    if (moving || needsRender) {
      currentOffsetY += dyOff * 0.22f;
      currentScrollY += dyScr * 0.20f;
      if (fabsf(targetOffsetY - currentOffsetY) <= 0.35f) currentOffsetY = targetOffsetY;
      if (fabsf(targetScrollY - currentScrollY) <= 0.35f) currentScrollY = targetScrollY;
      renderTeleprompter();
      needsRender = false;
      lastRenderMs = now;
    }
  }
  delay(2);
}
`;
}
