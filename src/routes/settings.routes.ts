import { Router } from "express";
import { getAllSettings, getSetting, updateSetting } from "../services/settings.service";
import { SettingKey, SETTINGS_DEFAULTS } from "../services/settings.default";
import { normalizeSetting } from "../utils/normalizeSetting";

const router = Router();

router.get("/", async (_req, res) => {
  const list = await getAllSettings();
  const normalized = list.map((s) => ({
    key: s.key,
    value: normalizeSetting(s.key as SettingKey, s.value),
  }));
  res.json(normalized);
});

router.get("/:key", async (req, res) => {
  const key = req.params.key as SettingKey;

  if (!(key in SETTINGS_DEFAULTS)) {
    return res.status(400).json({ error: "Unknown setting key" });
  }

  const defaultValue = SETTINGS_DEFAULTS[key];
  const value = await getSetting(key, defaultValue);
  res.json(value);
});

router.patch("/:key", async (req, res) => {
  const key = req.params.key as SettingKey;

  if (!(key in SETTINGS_DEFAULTS)) {
    return res.status(400).json({ error: "Unknown setting key" });
  }

  const incomingValue = req.body.value ?? SETTINGS_DEFAULTS[key];

  // Handle mutual exclusivity
  if (key === "standardParcel") {
    const sp = incomingValue as { enabled: boolean; percent: number; minimum: number };
    if (sp?.enabled === true) {
      await updateSetting("parcelPriceInclusive", false);
    }
  }

  if (key === "parcelPriceInclusive" && incomingValue === true) {
    await updateSetting("standardParcel", { enabled: false, percent: 0, minimum: 0 });
  }

  const updated = await updateSetting(key, incomingValue);
  res.json(updated.value);
});

export default router;