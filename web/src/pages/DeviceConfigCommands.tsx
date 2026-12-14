import { useEffect, useState } from "react";
import { useParams, useSearchParams, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n from "../i18n";
import {
  api,
  ApiError,
  type DeviceConfigCommand,
  type DeviceConfigCommandKey,
  type DeviceConfigCommandStatus,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { Alert, Badge, Button, Card, CardTitle, EmptyState, Field, Input, PageContainer, PageHeader, Pagination, Select, type BadgeTone } from "../components/ui";

// GT06 CONFIGURATION commands -- see api/app/gt06_config_commands.py for the
// full catalog. Reachable by the platform ONLY (super_admin/support, see the
// guard in App.tsx) -- the link leading here (Dashboard.tsx, Devices table) is
// also gated by isPlatform, same as "Edit" in that table.
//
// SENDING a command (as opposed to just viewing them) is super_admin ONLY -- see
// canSendCommands below, which mirrors client side the SAME rule the backend
// enforces (require_super_admin in device_config_commands.py). A button the
// backend would reject must never be shown enabled.
//
// The real raw GT06 text is ALWAYS built by the backend
// (app/gt06_config_commands.py) from these parameters -- this form never
// composes or sends free text.

type FieldType = "text" | "number" | "checkbox" | "select";

interface FieldDef {
  key: string;
  label: string; // i18n key under device_config.field
  type: FieldType;
  options?: string[]; // values; translated via device_config.opt.<value> when a key exists
  defaultValue?: string;
  placeholder?: string;
}

// Same four commands as HIGH_RISK_COMMAND_KEYS in app/gt06_config_commands.py --
// they change WHERE the device connects/publishes, or can leave it with broken
// firmware. Same friction as "Cut engine" (DeviceEngineControls): type the
// device label before the button is enabled.
const HIGH_RISK_KEYS: ReadonlySet<DeviceConfigCommandKey> = new Set(["server", "apn", "rservice", "update_firmware"]);

// Groups the picker by source confidence -- 40 ungrouped commands would be
// unreadable. Same rule documented in gt06_config_commands.py: confirmed against
// real hardware > confirmed by a second independent source > single source, not
// yet confirmed.
const COMMAND_GROUPS: { id: string; keys: DeviceConfigCommandKey[] }[] = [
  {
    id: "confirmed_hw",
    keys: ["corekitsw", "server", "apn", "upload_url", "filelist_url", "uploadsw", "timezone", "timer", "anglerep", "sosalm"],
  },
  {
    id: "confirmed_second",
    keys: [
      "mileage", "timesync", "timer_acc_off", "accrep", "crashalm",
      "rapidacc_sensitivity", "rapiddec_sensitivity", "rapidturn_sensitivity",
      "rapidtest", "reboot", "uart", "rservice",
    ],
  },
  {
    id: "unconfirmed",
    keys: [
      "senalm", "recordaudio", "recordaudio_sub", "volume", "exdevicesw",
      "sensor", "shock", "mile", "defense_time", "shutdowntime", "exbatalm",
      "fatigue", "filter", "collide", "video_capture", "picture_capture",
      "speed", "update_firmware",
    ],
  },
  {
    id: "power",
    keys: ["wakeup_query"],
  },
];

const COMMAND_FIELDS: Record<DeviceConfigCommandKey, FieldDef[]> = {
  corekitsw: [],
  server: [
    { key: "host", label: "host_ip", type: "text", placeholder: "203.0.113.10" },
    { key: "port", label: "port", type: "number", defaultValue: "5023" },
    { key: "mode", label: "mode", type: "select", options: ["1", "0"], defaultValue: "1" },
  ],
  apn: [
    { key: "name", label: "apn_name", type: "text", placeholder: "internet" },
    { key: "apn", label: "apn", type: "text", placeholder: "internet" },
    { key: "user", label: "user_optional", type: "text" },
    { key: "password", label: "password_optional", type: "text" },
  ],
  upload_url: [
    { key: "host", label: "host_ip_platform", type: "text", placeholder: "203.0.113.10" },
    { key: "port", label: "port", type: "number", defaultValue: "8083" },
  ],
  filelist_url: [
    { key: "host", label: "host_ip_platform", type: "text", placeholder: "203.0.113.10" },
    { key: "port", label: "port", type: "number", defaultValue: "8083" },
  ],
  uploadsw: [
    { key: "alarm_type", label: "alarm_type", type: "select", options: ["SOS", "CRASH", "RAPIDACC", "RAPIDDEC", "RAPIDTURN"] },
    { key: "enabled", label: "auto_upload_enabled", type: "checkbox" },
  ],
  timezone: [{ key: "offset", label: "tz_offset", type: "text", placeholder: "-07:00" }],
  timer: [{ key: "seconds", label: "interval_seconds", type: "number", defaultValue: "60" }],
  anglerep: [{ key: "degrees", label: "angle_degrees", type: "number", defaultValue: "10" }],
  sosalm: [],
  mileage: [{ key: "initial_meters", label: "initial_meters", type: "number" }],
  timesync: [],
  timer_acc_off: [{ key: "seconds", label: "interval_seconds", type: "number", defaultValue: "3600" }],
  accrep: [{ key: "enabled", label: "enabled", type: "checkbox" }],
  crashalm: [{ key: "sensitivity", label: "sensitivity", type: "select", options: ["1", "2", "3"], defaultValue: "2" }],
  rapidacc_sensitivity: [{ key: "sensitivity", label: "sensitivity", type: "select", options: ["1", "2", "3"], defaultValue: "2" }],
  rapiddec_sensitivity: [{ key: "sensitivity", label: "sensitivity", type: "select", options: ["1", "2", "3"], defaultValue: "2" }],
  rapidturn_sensitivity: [{ key: "sensitivity", label: "sensitivity", type: "select", options: ["1", "2", "3"], defaultValue: "2" }],
  rapidtest: [
    { key: "accel_threshold", label: "accel_threshold", type: "number", defaultValue: "30" },
    { key: "decel_threshold", label: "decel_threshold", type: "number", defaultValue: "40" },
    { key: "turn_threshold", label: "turn_threshold", type: "number", defaultValue: "70" },
  ],
  reboot: [],
  uart: [
    { key: "trigger_mode", label: "trigger_mode", type: "select", options: ["disabled", "trigger_on_close", "trigger_on_open"], defaultValue: "trigger_on_close" },
    { key: "acc_state", label: "acc_state", type: "select", options: ["any", "acc_on", "acc_off"], defaultValue: "any" },
    { key: "interval_seconds", label: "detection_interval", type: "number", defaultValue: "60" },
    { key: "max_speed_kmh", label: "max_speed", type: "number", defaultValue: "100" },
    { key: "action", label: "trigger_action", type: "select", options: ["short_video", "photo"], defaultValue: "short_video" },
    { key: "voice_broadcast", label: "voice_broadcast", type: "select", options: ["none", "seatbelt", "door_sensor"], defaultValue: "none" },
  ],
  rservice: [
    { key: "host", label: "rtmp_host", type: "text", placeholder: "fleet.example.com" },
    { key: "port", label: "port", type: "number", defaultValue: "1935" },
    { key: "app", label: "rtmp_app", type: "text", defaultValue: "live" },
  ],
  senalm: [{ key: "sensitivity", label: "sensitivity", type: "select", options: ["1", "2", "3"], defaultValue: "2" }],
  recordaudio: [{ key: "enabled", label: "enabled", type: "checkbox" }],
  recordaudio_sub: [{ key: "enabled", label: "enabled", type: "checkbox" }],
  volume: [{ key: "level", label: "volume_level", type: "number", defaultValue: "0" }],
  exdevicesw: [{ key: "enabled", label: "enabled", type: "checkbox" }],
  sensor: [{ key: "value", label: "value_0_255", type: "number", defaultValue: "255" }],
  shock: [{ key: "value", label: "value", type: "number", defaultValue: "20" }],
  mile: [{ key: "use_mph", label: "use_mph", type: "checkbox" }],
  defense_time: [{ key: "minutes", label: "delay_minutes", type: "number", defaultValue: "2" }],
  shutdowntime: [{ key: "minutes", label: "delay_minutes", type: "number", defaultValue: "30" }],
  wakeup_query: [],
  exbatalm: [
    { key: "mode", label: "mode", type: "number", defaultValue: "0" },
    { key: "voltage", label: "threshold_voltage", type: "number", defaultValue: "115" },
  ],
  fatigue: [
    { key: "param_a", label: "param_a", type: "number", defaultValue: "4" },
    { key: "param_b", label: "param_b", type: "number", defaultValue: "5" },
  ],
  filter: [{ key: "seconds", label: "seconds", type: "number", defaultValue: "5" }],
  collide: [
    { key: "p1", label: "param_1", type: "number", defaultValue: "0" },
    { key: "p2", label: "param_2", type: "number", defaultValue: "225" },
    { key: "p3", label: "param_3", type: "number", defaultValue: "0" },
    { key: "p4", label: "param_4", type: "number", defaultValue: "15" },
    { key: "p5", label: "param_5", type: "number", defaultValue: "6" },
    { key: "p6", label: "param_6", type: "number", defaultValue: "70" },
    { key: "p7", label: "param_7", type: "number", defaultValue: "200" },
  ],
  video_capture: [
    { key: "direction", label: "camera", type: "select", options: ["in", "out"] },
    { key: "duration_seconds", label: "duration_seconds", type: "number", defaultValue: "3" },
  ],
  picture_capture: [
    { key: "mode", label: "camera", type: "select", options: ["in", "out", "inout"] },
  ],
  speed: [
    { key: "p1", label: "param_1", type: "number", defaultValue: "10" },
    { key: "p2", label: "param_2", type: "number", defaultValue: "90" },
    { key: "p3", label: "param_3", type: "number", defaultValue: "1" },
  ],
  update_firmware: [
    { key: "url", label: "firmware_url", type: "text", placeholder: "https://jimi-ota.oss-cn-hongkong.aliyuncs.com/JC261_OTA/.../update.zip" },
  ],
};

const STATUS_KEY: Record<DeviceConfigCommandStatus, string> = {
  pending: "device_config.status_pending",
  success: "device_config.status_success",
  failed: "device_config.status_failed",
  timeout: "device_config.status_timeout",
  device_offline: "device_config.status_offline",
};

const STATUS_TONE: Record<DeviceConfigCommandStatus, BadgeTone> = {
  pending: "brand",
  success: "success",
  failed: "danger",
  timeout: "warning",
  device_offline: "muted",
};

function defaultParamsFor(key: DeviceConfigCommandKey): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of COMMAND_FIELDS[key]) {
    out[f.key] = f.defaultValue ?? (f.type === "checkbox" ? "false" : f.type === "select" ? f.options![0] : "");
  }
  return out;
}

function buildParamsPayload(key: DeviceConfigCommandKey, raw: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of COMMAND_FIELDS[key]) {
    const v = raw[f.key];
    if (f.type === "number") out[f.key] = v === "" ? undefined : Number(v);
    else if (f.type === "checkbox") out[f.key] = v === "true";
    else if (v !== "") out[f.key] = v;
  }
  return out;
}

const PAGE_LIMIT = 20;

export default function DeviceConfigCommands() {
  const { t } = useTranslation();
  const { deviceId } = useParams<{ deviceId: string }>();
  const [searchParams] = useSearchParams();
  const deviceLabel = searchParams.get("device_label") ?? t("device_config.this_unit");
  const { role } = useAuth();
  // Mirrors client side the SAME rule the backend enforces (require_super_admin)
  // -- support can still see the history below, but never sees a "Send" button
  // the backend would reject with 403.
  const canSendCommands = role === "super_admin";

  const [commandKey, setCommandKey] = useState<DeviceConfigCommandKey>("corekitsw");
  const [params, setParams] = useState<Record<string, string>>(defaultParamsFor("corekitsw"));
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<DeviceConfigCommand | null>(null);

  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ items: DeviceConfigCommand[]; total: number } | null>(null);

  function selectCommand(key: DeviceConfigCommandKey) {
    setCommandKey(key);
    setParams(defaultParamsFor(key));
    setConfirmText("");
    setError(null);
  }

  async function reloadHistory() {
    if (!deviceId) return;
    try {
      setPage(await api.listDeviceConfigCommands(deviceId, { limit: PAGE_LIMIT, offset }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("errors.load_history"));
    }
  }

  useEffect(() => {
    reloadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId, offset]);

  async function send() {
    if (!deviceId) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.sendDeviceConfigCommand(deviceId, commandKey, buildParamsPayload(commandKey, params));
      setLastResult(result);
      setOffset(0);
      await reloadHistory();
      setConfirmText("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("device_config.send_error"));
    } finally {
      setBusy(false);
    }
  }

  if (!deviceId) return null;

  const fields = COMMAND_FIELDS[commandKey];
  const highRisk = HIGH_RISK_KEYS.has(commandKey);
  const canSend = canSendCommands && !busy && (!highRisk || confirmText === deviceLabel);

  return (
    <PageContainer>
      <PageHeader
        title={t("device_config.title")}
        description={t("device_config.description", { name: deviceLabel })}
      />

      <Card className="space-y-3">
        <CardTitle>{t("device_config.send_section")}</CardTitle>
        {error && <Alert>{error}</Alert>}
        {!canSendCommands && (
          <Alert>{t("device_config.support_note")}</Alert>
        )}

        <Field label={t("device_config.field_command")}>
          <Select value={commandKey} onChange={(e) => selectCommand(e.target.value as DeviceConfigCommandKey)} disabled={!canSendCommands}>
            {COMMAND_GROUPS.map((group) => (
              <optgroup key={group.id} label={t(`device_config.group.${group.id}`)}>
                {group.keys.map((key) => (
                  <option key={key} value={key}>
                    {t(`device_config.cmd.${key}`)}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </Field>
        <p className="text-xs text-ink-dim">{t(`device_config.cmd_desc.${commandKey}`)}</p>

        {fields.map((f) => (
          <Field key={f.key} label={t(`device_config.field.${f.label}`)}>
            {f.type === "select" ? (
              <Select value={params[f.key]} onChange={(e) => setParams((p) => ({ ...p, [f.key]: e.target.value }))} disabled={!canSendCommands}>
                {f.options!.map((opt) => (
                  <option key={opt} value={opt}>
                    {t(`device_config.opt.${opt}`, { defaultValue: opt })}
                  </option>
                ))}
              </Select>
            ) : f.type === "checkbox" ? (
              <input
                type="checkbox"
                checked={params[f.key] === "true"}
                onChange={(e) => setParams((p) => ({ ...p, [f.key]: e.target.checked ? "true" : "false" }))}
                disabled={!canSendCommands}
                className="h-4 w-4"
              />
            ) : (
              <Input
                type={f.type === "number" ? "number" : "text"}
                value={params[f.key]}
                placeholder={f.placeholder}
                onChange={(e) => setParams((p) => ({ ...p, [f.key]: e.target.value }))}
                disabled={!canSendCommands}
              />
            )}
          </Field>
        ))}

        {highRisk && canSendCommands && (
          <div className="space-y-2 rounded-sm border border-red-500/40 bg-red-500/5 p-2">
            <p className="text-sm text-ink">
              {t("device_config.high_risk_before")}{" "}
              <span className="font-data font-semibold text-ink">{deviceLabel}</span> {t("device_config.high_risk_after")}
            </p>
            <Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={deviceLabel} />
          </div>
        )}

        <Button disabled={!canSend} onClick={send}>
          {busy ? t("device_config.btn_sending") : t("device_config.btn_send")}
        </Button>

        {lastResult && (
          <div className="space-y-1 rounded-sm border border-line-strong bg-surface-2 p-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-data text-ink">{lastResult.raw_text}</span>
              <Badge tone={STATUS_TONE[lastResult.status]}>{t(STATUS_KEY[lastResult.status])}</Badge>
            </div>
            <p className="text-ink-dim">
              {t("device_config.device_reply")} {lastResult.device_reply ? <span className="font-data text-ink">{lastResult.device_reply}</span> : t("device_config.no_reply")}
            </p>
          </div>
        )}
      </Card>

      <Card>
        <CardTitle>{t("device_config.history_section")}</CardTitle>
        {page == null ? (
          <p className="text-sm text-ink-faint">{t("common.loading")}</p>
        ) : page.items.length === 0 ? (
          <EmptyState>{t("device_config.no_history")}</EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line">
              {page.items.map((c) => (
                <li key={c.id} className="space-y-1 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-ink">{t(`device_config.cmd.${c.command_key}`)}</span>
                    <Badge tone={STATUS_TONE[c.status]}>{t(STATUS_KEY[c.status])}</Badge>
                  </div>
                  <p className="font-data text-xs text-ink-dim">{c.raw_text}</p>
                  <p className="text-xs text-ink-dim">
                    {t("device_config.requested_by")} {c.requested_by_email} · {new Date(c.requested_at).toLocaleString(i18n.language)}
                  </p>
                  <p className="text-xs text-ink-dim">
                    {t("device_config.device_reply")} {c.device_reply ? <span className="font-data text-ink">{c.device_reply}</span> : t("device_config.no_reply")}
                  </p>
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <Pagination total={page.total} limit={PAGE_LIMIT} offset={offset} onOffsetChange={setOffset} />
            </div>
          </>
        )}
      </Card>

      <Link to="/admin" className="text-sm font-medium text-brand-700 hover:underline">
        {t("device_config.back_to_admin")}
      </Link>
    </PageContainer>
  );
}
