#!/usr/bin/env node
/**
 * ASTRAL FALL — Story & Dialogue Data Validator + CSV / AI Voice Sheet Exporter
 * Zero external dependencies (Node.js v22+).
 *
 * Usage:
 *   node scripts/validate_story.mjs
 *   node scripts/validate_story.mjs --export-csv
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "story", "data");
const EXPORT_DIR = path.join(ROOT, "story", "exports");

const VALID_TRIGGERS = new Set(["CUTSCENE", "DIALOGUE", "CHOICE", "BARK", "BOSS_PHASE"]);
const VALID_PLAYER_CLASSES = new Set(["ALL", "CHR-SM-001", "CHR-BSK-001", "CHR-ARC-001", "CHR-RNG-001"]);
const PLAYABLE_CLASSES = ["CHR-SM-001", "CHR-BSK-001", "CHR-ARC-001", "CHR-RNG-001"];
const VALID_EXPRESSIONS = new Set(["Neutral", "Fierce", "Shout", "Hit", "CalmSmile", "BrowUp"]);
const VALID_VOICE_TIERS = new Set(["FULL", "SHORT_SFX", "NONE"]);
const VALID_VOICE_TONES = new Set([
  "calm_weary",
  "cold_resolve",
  "urgent_shout",
  "tragic_whisper",
  "gruff_warm",
  "quiet_sorrow",
  "hollow_echo",
  "none",
]);
const VALID_DELIVERY_MODES = new Set(["IN_PERSON", "COMMS_CRYSTAL", "VOICE_OVER", "BOSS_WORLD", "JOURNAL_TEXT"]);
const VALID_SPEAKERS = new Set([
  "PLAYER_COMMON",
  "CHR-SM-001",
  "CHR-BSK-001",
  "CHR-ARC-001",
  "CHR-RNG-001",
  "NPC-HUB-001",
  "NPC-HUB-002",
  "NPC-HUB-003",
  "NPC-HUB-004",
  "NPC-PRO-001",
  "NPC-PRO-002",
  "NPC-ACT1-001",
  "NPC-ACT2-001",
  "NPC-ACT2-002",
  "NPC-ACT2-003",
  "BOS-PRO-001",
  "BOS-ACT1-001",
  "BOS-ACT1-002",
  "BOS-ACT2-001",
  "BOS-ACT2-002",
  "SYSTEM_LORE",
]);

// Exact animation sets verified from assets_source/manifests/CHR-*.json
const COMMON_ANIMS = new Set([
  "Idle_Loop",
  "Jog_Fwd_Loop",
  "Sprint_Loop",
  "Roll",
  "Jump_Start",
  "Hit_Knockback",
  "Death01",
  "Consume",
  "NONE",
]);
const CLASS_ALLOWED_ANIMS = {
  "CHR-SM-001": new Set([...COMMON_ANIMS, "Walk_Loop", "Idle_FoldArms_Loop", "Sword_Idle", "Sword_Attack", "Sword_Regular_Combo", "Sword_Heavy_Combo", "Sword_Dash", "Sword_Block"]),
  "CHR-BSK-001": new Set([...COMMON_ANIMS, "Walk_Loop", "Idle_FoldArms_Loop", "Sword_Idle", "Sword_Attack", "Sword_Regular_Combo", "Sword_Heavy_Combo", "Sword_Dash", "Sword_Block"]),
  "CHR-ARC-001": new Set([...COMMON_ANIMS, "Walk_Formal_Loop", "Interact", "Idle_Torch_Loop", "Spell_Simple_Idle_Loop", "Spell_Simple_Enter", "Spell_Simple_Shoot", "Spell_Simple_Exit"]),
  "CHR-RNG-001": new Set([...COMMON_ANIMS, "Walk_Formal_Loop", "Pistol_Idle_Loop", "Pistol_Aim_Neutral", "Pistol_Shoot", "Slide_Loop"]),
};
const ALL_VALID_ANIMS = new Set([
  ...COMMON_ANIMS,
  ...CLASS_ALLOWED_ANIMS["CHR-SM-001"],
  ...CLASS_ALLOWED_ANIMS["CHR-ARC-001"],
  ...CLASS_ALLOWED_ANIMS["CHR-RNG-001"],
]);

// Forbidden legacy names / glossary violations inside text_ko
const FORBIDDEN_PATTERNS = [
  { label: "가렌", re: /가렌/ },
  { label: "볼칸", re: /볼칸/ },
  { label: "셀린", re: /셀린/ },
  { label: "엘라", re: /엘라/ },
  { label: "노아", re: /노아/ },
  { label: "마르타", re: /마르타/ },
  { label: "오린", re: /오린/ },
  { label: "아스트랄 검", re: /아스트랄\s*검/ },
  { label: "레벨업", re: /레벨\s*업/ },
  { label: "파티 매칭", re: /파티\s*매칭/ },
  { label: "체력 포션", re: /체력\s*포션/ },
  { label: "마나", re: /(?:^|[\s"'(\[.,!?·…])마나(?:가|를|는|도|의|로|에|[\s"')\].,!?·…]|$)/ },
];

function csvEscape(val) {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function validateFile(filePath) {
  const rel = path.relative(ROOT, filePath);
  const errors = [];
  const warnings = [];
  let data;

  try {
    data = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    return { rel, errors: [`Invalid JSON: ${err.message}`], warnings, lines: [] };
  }

  for (const key of ["schema_version", "act_id", "title", "quests", "lines"]) {
    if (!(key in data)) errors.push(`Missing top-level field: ${key}`);
  }
  if (!Array.isArray(data.quests) || !Array.isArray(data.lines)) {
    errors.push(`'quests' and 'lines' must be arrays.`);
    return { rel, errors, warnings, lines: [] };
  }

  const questIds = new Set(data.quests.map((q) => q.quest_id));
  const lineIds = new Set();

  for (const line of data.lines) {
    if (lineIds.has(line.line_id)) {
      errors.push(`Duplicate line_id: ${line.line_id}`);
    }
    lineIds.add(line.line_id);
  }

  for (const line of data.lines) {
    const id = line.line_id || "<missing_id>";

    if (line.string_key !== line.line_id) {
      errors.push(`${id}: string_key (${line.string_key}) must match line_id`);
    }
    if (!questIds.has(line.quest_id)) {
      errors.push(`${id}: unknown quest_id '${line.quest_id}'`);
    }
    if (!VALID_TRIGGERS.has(line.trigger)) {
      errors.push(`${id}: invalid trigger '${line.trigger}'`);
    }
    if (!VALID_PLAYER_CLASSES.has(line.player_class)) {
      errors.push(`${id}: invalid player_class '${line.player_class}'`);
    }
    if (!VALID_SPEAKERS.has(line.speaker_id)) {
      errors.push(`${id}: invalid speaker_id '${line.speaker_id}'`);
    }
    if (!VALID_DELIVERY_MODES.has(line.delivery_mode)) {
      errors.push(`${id}: invalid delivery_mode '${line.delivery_mode}'`);
    }
    if (!VALID_EXPRESSIONS.has(line.expression)) {
      errors.push(`${id}: invalid expression '${line.expression}'`);
    }
    if (!ALL_VALID_ANIMS.has(line.anim)) {
      errors.push(`${id}: invalid anim '${line.anim}'`);
    }
    if (CLASS_ALLOWED_ANIMS[line.speaker_id] && !CLASS_ALLOWED_ANIMS[line.speaker_id].has(line.anim)) {
      errors.push(`${id}: anim '${line.anim}' is not in ${line.speaker_id} manifest`);
    }
    if (!VALID_VOICE_TIERS.has(line.voice_tier)) {
      errors.push(`${id}: invalid voice_tier '${line.voice_tier}'`);
    }
    if (!VALID_VOICE_TONES.has(line.voice_tone)) {
      errors.push(`${id}: invalid voice_tone '${line.voice_tone}'`);
    }
    if (line.voice_tier !== "NONE" && line.voice_tone === "none") {
      warnings.push(`${id}: voiced line (${line.voice_tier}) has voice_tone 'none'`);
    }

    // Character length guardrails (mobile UI contract)
    const text = String(line.text_ko ?? "");
    const len = text.length;
    if (len === 0) {
      errors.push(`${id}: empty text_ko`);
    }
    if ((line.trigger === "DIALOGUE" || line.trigger === "CUTSCENE") && line.delivery_mode !== "JOURNAL_TEXT" && len > 55) {
      errors.push(`${id}: text_ko length ${len} exceeds mobile 55-char limit ("${text}")`);
    }
    if ((line.trigger === "BARK" || line.trigger === "BOSS_PHASE") && len > 40) {
      errors.push(`${id}: BARK/BOSS_PHASE text_ko length ${len} exceeds 40-char limit ("${text}")`);
    }

    // AI TTS guardrail: FULL voiced lines must not contain {PLAYER_NAME}
    if (line.voice_tier === "FULL" && text.includes("{PLAYER_NAME}")) {
      errors.push(`${id}: voice_tier FULL must not contain {PLAYER_NAME} token (use title/pronoun instead)`);
    }

    // Glossary / legacy name check
    for (const { label, re } of FORBIDDEN_PATTERNS) {
      if (re.test(text)) {
        errors.push(`${id}: forbidden legacy/glossary term '${label}' in text_ko ("${text}")`);
      }
    }

    // Choices validation
    if (!Array.isArray(line.choices)) {
      errors.push(`${id}: choices must be an array`);
    } else {
      if (line.trigger === "CHOICE" && line.choices.length < 2) {
        errors.push(`${id}: trigger CHOICE must define at least 2 choices`);
      }
      for (const ch of line.choices) {
        if (String(ch.text_ko ?? "").length > 24) {
          errors.push(`${id}/${ch.choice_id}: choice text exceeds 24 chars ("${ch.text_ko}")`);
        }
        if (ch.next_id !== "SCENE_END" && !lineIds.has(ch.next_id)) {
          errors.push(`${id}/${ch.choice_id}: broken choice next_id '${ch.next_id}'`);
        }
      }
    }

    // Class branch routing validation
    if (!Array.isArray(line.class_next)) {
      errors.push(`${id}: class_next must be an array`);
    } else if (line.class_next.length > 0) {
      const covered = new Set();
      for (const route of line.class_next) {
        covered.add(route.player_class);
        if (route.next_id !== "SCENE_END" && !lineIds.has(route.next_id)) {
          errors.push(`${id}: broken class_next target '${route.next_id}' for ${route.player_class}`);
        }
      }
      for (const cls of PLAYABLE_CLASSES) {
        if (!covered.has(cls)) {
          errors.push(`${id}: class_next missing route for ${cls}`);
        }
      }
    }

    // Linear next_id validation
    if (line.next_id !== "SCENE_END" && line.next_id !== "WAIT_CHOICE" && line.next_id !== "WAIT_CLASS_BRANCH") {
      if (!lineIds.has(line.next_id)) {
        errors.push(`${id}: broken next_id '${line.next_id}'`);
      }
    }
  }

  return { rel, errors, warnings, lines: data.lines, act_id: data.act_id };
}

function main() {
  const exportCsv = process.argv.includes("--export-csv");
  if (!fs.existsSync(DATA_DIR)) {
    console.log("No story/data directory yet. Validator ready.");
    process.exit(0);
  }

  const files = fs
    .readdirSync(DATA_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => path.join(DATA_DIR, f));

  if (files.length === 0) {
    console.log("No JSON files in story/data/ yet. Validator ready.");
    process.exit(0);
  }

  let totalErrors = 0;
  let totalWarnings = 0;
  let totalLines = 0;
  let fullVoiceCount = 0;
  let shortVoiceCount = 0;
  const allRows = [];

  for (const fp of files) {
    const res = validateFile(fp);
    totalLines += res.lines.length;
    totalErrors += res.errors.length;
    totalWarnings += res.warnings.length;

    for (const l of res.lines) {
      if (l.voice_tier === "FULL") fullVoiceCount++;
      if (l.voice_tier === "SHORT_SFX") shortVoiceCount++;
      allRows.push({ act_id: res.act_id, ...l });
    }

    const status = res.errors.length === 0 ? "PASS" : "FAIL";
    console.log(`[${status}] ${res.rel} — ${res.lines.length} lines (${res.errors.length} errors, ${res.warnings.length} warnings)`);
    for (const e of res.errors) console.error(`  ERROR: ${e}`);
    for (const w of res.warnings) console.warn(`  WARN : ${w}`);
  }

  const voiceRatio = totalLines > 0 ? (((fullVoiceCount + shortVoiceCount) / totalLines) * 100).toFixed(1) : "0.0";
  console.log(`\nSummary: ${files.length} files, ${totalLines} lines | AI Voice: ${fullVoiceCount} FULL + ${shortVoiceCount} SHORT_SFX (${voiceRatio}%) | Errors: ${totalErrors}`);

  if (totalErrors > 0) {
    process.exit(1);
  }

  if (exportCsv) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
    const headers = [
      "act_id",
      "quest_id",
      "scene_id",
      "line_id",
      "string_key",
      "trigger",
      "player_class",
      "speaker_id",
      "speaker_name",
      "delivery_mode",
      "expression",
      "anim",
      "voice_tier",
      "voice_tone",
      "char_len",
      "text_ko",
      "choices_summary",
      "next_id",
      "camera_sfx_note",
    ];

    const toRow = (r) =>
      [
        r.act_id,
        r.quest_id,
        r.scene_id,
        r.line_id,
        r.string_key,
        r.trigger,
        r.player_class,
        r.speaker_id,
        r.speaker_name,
        r.delivery_mode,
        r.expression,
        r.anim,
        r.voice_tier,
        r.voice_tone,
        String(r.text_ko ?? "").length,
        r.text_ko,
        (r.choices || []).map((c) => `${c.choice_id}:${c.text_ko}->${c.next_id}`).join(" | "),
        r.next_id,
        r.camera_sfx_note,
      ]
        .map(csvEscape)
        .join(",");

    const bom = "\uFEFF"; // UTF-8 BOM for clean Korean display in Excel
    fs.writeFileSync(
      path.join(EXPORT_DIR, "all_dialogue_lines.csv"),
      bom + [headers.join(","), ...allRows.map(toRow)].join("\n") + "\n",
      "utf8"
    );

    const voicedRows = allRows.filter((r) => r.voice_tier === "FULL" || r.voice_tier === "SHORT_SFX");
    const voiceHeaders = ["act_id", "line_id", "speaker_id", "speaker_name", "voice_tier", "voice_tone", "delivery_mode", "text_ko", "camera_sfx_note"];
    const toVoiceRow = (r) =>
      [r.act_id, r.line_id, r.speaker_id, r.speaker_name, r.voice_tier, r.voice_tone, r.delivery_mode, r.text_ko, r.camera_sfx_note]
        .map(csvEscape)
        .join(",");
    fs.writeFileSync(
      path.join(EXPORT_DIR, "ai_voice_batch.csv"),
      bom + [voiceHeaders.join(","), ...voicedRows.map(toVoiceRow)].join("\n") + "\n",
      "utf8"
    );

    console.log(`Exported CSVs to story/exports/ (${allRows.length} total lines, ${voicedRows.length} AI voice lines).`);
  }
}

main();
