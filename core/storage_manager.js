/**
 * 存储管理：userData/storage 目录与默认 config/roles/chat_history
 * 主进程在 app.whenReady 时调用 ensureStorage() 初始化
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

function getStorageDir() {
  return path.join(app.getPath('userData'), 'storage');
}

function getStoragePath(filename) {
  return path.join(getStorageDir(), filename);
}

const defaultConfig = {
  llm: {
    type: 'ollama',
    base_url: 'http://127.0.0.1:11434',
    model: 'qwen2.5',
  },
  tts: { enabled: false },
  windowSize: { width: 320, height: 480 },
  modelScale: 0.35,
  bubbleEnabled: true,
};

const defaultRoles = [];

const defaultChatHistory = [];

/** 气泡文案：问候语等，可编辑 userData/storage/bubble_content.json */
const defaultBubbleContent = {
  greeting: '你好呀，我是桌面宠物～',
  idle: '…',
};

function ensureStorage() {
  const dir = getStorageDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const configPath = getStoragePath('config.json');
  if (!fs.existsSync(configPath)) {
    fs.writeFileSync(configPath, JSON.stringify(defaultConfig, null, 2), 'utf8');
  }
  const rolesPath = getStoragePath('roles.json');
  if (!fs.existsSync(rolesPath)) {
    fs.writeFileSync(rolesPath, JSON.stringify(defaultRoles, null, 2), 'utf8');
  }
  const chatPath = getStoragePath('chat_history.json');
  if (!fs.existsSync(chatPath)) {
    fs.writeFileSync(chatPath, JSON.stringify(defaultChatHistory, null, 2), 'utf8');
  }
  const bubbleContentPath = getStoragePath('bubble_content.json');
  if (!fs.existsSync(bubbleContentPath)) {
    fs.writeFileSync(bubbleContentPath, JSON.stringify(defaultBubbleContent, null, 2), 'utf8');
  }
}

module.exports = {
  getStorageDir,
  getStoragePath,
  ensureStorage,
  defaultConfig,
  defaultRoles,
  defaultChatHistory,
  defaultBubbleContent,
};
