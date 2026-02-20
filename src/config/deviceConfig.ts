import fs from "fs";
import path from "path";

export type DeviceConfig = {
  posId: string;
  isSeeded: boolean;
  isBackupDone: boolean;
};

const dockerPath = "/config/pos-config.json";
const windowsPath = "C:\\ProgramData\\POS\\pos-config.json";

const CONFIG_PATH = fs.existsSync(dockerPath) ? dockerPath : windowsPath;

function ensureFolder() {
  const dir = path.dirname(CONFIG_PATH);

  if (fs.existsSync(dir)) return;

  try {
    fs.mkdirSync(dir, { recursive: true });
  }
  catch {
    console.error("\n========== POS SETUP REQUIRED ==========");
    console.error("Cannot create folder:", dir);
    console.error("Run application once as Administrator");
    console.error(`Or manually create: mkdir "${dir}"`);
    console.error("========================================\n");
    process.exit(1);
  }
}

function writeConfig(config: DeviceConfig) {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
  }
  catch {
    console.error("\n========== POS PERMISSION ERROR ==========");
    console.error("Cannot write:", CONFIG_PATH);
    console.error("Give write permission to POS folder");
    console.error("==========================================\n");
    process.exit(1);
  }
}

export function getDeviceConfig(): DeviceConfig {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, "utf-8");
    return JSON.parse(raw);
  } catch {
    ensureFolder();
    const defaultConfig: DeviceConfig = {
      posId: "UNREGISTERED",
      isSeeded: false,
      isBackupDone: false
    };
    writeConfig(defaultConfig);
    return defaultConfig;
  }
}

export function updateDeviceConfig(patch: Partial<DeviceConfig>) {
  const current = getDeviceConfig();
  const updated = { ...current, ...patch };
  writeConfig(updated);
}