import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE_URL = process.env.REISSBRETT_URL || "https://reissbrett.hylox.org";
const TOKEN = process.env.REISSBRETT_TOKEN;

if (!TOKEN) {
  console.error("REISSBRETT_TOKEN environment variable is required");
  process.exit(1);
}

// ── HTTP helper ─────────────────────────────────────────────────────────────

async function api(method, path, body) {
  const url = `${BASE_URL}/api/agent${path}`;
  const opts = {
    method,
    headers: {
      "Authorization": `Bearer ${TOKEN}`,
      "Content-Type": "application/json; charset=utf-8",
    },
  };
  if (body) opts.body = JSON.stringify(body);

  const resp = await fetch(url, opts);
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`API ${method} ${path}: ${resp.status} ${text}`);
  }
  return resp.json();
}

function text(content) {
  return { content: [{ type: "text", text: typeof content === "string" ? content : JSON.stringify(content, null, 2) }] };
}

function error(msg) {
  return { content: [{ type: "text", text: JSON.stringify({ error: msg }) }], isError: true };
}

// ── Server ──────────────────────────────────────────────────────────────────

const server = new McpServer({
  name: "reissbrett",
  version: "1.0.0",
});

// ── Tools ───────────────────────────────────────────────────────────────────

server.tool(
  "get_project",
  "Projekt mit allen Sections und Kommentaren laden. IMMER zuerst aufrufen um den aktuellen Stand zu lesen.",
  {},
  async () => {
    try { return text(await api("GET", "/project")); }
    catch (e) { return error(e.message); }
  }
);

server.tool(
  "update_sections",
  "Sections erstellen oder aktualisieren (Upsert nach ID). Bestehende Sections mit gleicher ID werden überschrieben, neue IDs werden angelegt. Vor dem Update wird automatisch ein Snapshot erstellt.",
  {
    sections: z.array(z.object({
      id: z.string().describe("Section-ID. Bestehende ID = Update, neue ID = Anlegen."),
      title: z.string().optional().describe("Section-Titel"),
      content: z.string().optional().describe("Markdown-Content der Section"),
    })).describe("Array von Sections die erstellt oder aktualisiert werden sollen"),
  },
  async ({ sections }) => {
    try { return text(await api("POST", "/sections", { sections })); }
    catch (e) { return error(e.message); }
  }
);

server.tool(
  "add_comment",
  "Kommentar zu einer Section hinzufügen. Mit lineContext wird der Kommentar inline neben dem passenden Absatz angezeigt. Ohne lineContext erscheint er am Ende der Section.",
  {
    sectionId: z.string().describe("ID der Section"),
    content: z.string().describe("Kommentar-Text"),
    author: z.string().optional().describe("Name des Autors (Default: 'agent')"),
    lineContext: z.string().optional().describe("Exakter Text eines Absatzes in der Section. Der Kommentar erscheint dann inline neben diesem Absatz. Tipp: Erst get_project aufrufen, Content lesen, dann den exakten Text eines Absatzes als lineContext verwenden."),
  },
  async ({ sectionId, content, author, lineContext }) => {
    try {
      const body = { sectionId, content };
      if (author) body.author = author;
      if (lineContext) body.lineContext = lineContext;
      return text(await api("POST", "/comment", body));
    } catch (e) { return error(e.message); }
  }
);

server.tool(
  "list_snapshots",
  "Alle Snapshots (Versionen) des Projekts auflisten. Snapshots werden automatisch vor Agent-Updates erstellt.",
  {},
  async () => {
    try { return text(await api("GET", "/snapshots")); }
    catch (e) { return error(e.message); }
  }
);

server.tool(
  "create_snapshot",
  "Manuellen Snapshot des aktuellen Projektstands erstellen.",
  {
    reason: z.string().optional().describe("Grund für den Snapshot (z.B. 'vor Aufräumung')"),
  },
  async ({ reason }) => {
    try { return text(await api("POST", "/snapshot", { reason: reason || "manual snapshot" })); }
    catch (e) { return error(e.message); }
  }
);

server.tool(
  "restore_snapshot",
  "Einen früheren Snapshot wiederherstellen. Erstellt automatisch einen Snapshot vom aktuellen Stand bevor wiederhergestellt wird.",
  {
    file: z.string().describe("Dateiname des Snapshots (aus list_snapshots)"),
  },
  async ({ file }) => {
    try { return text(await api("POST", `/snapshots/${file}/restore`)); }
    catch (e) { return error(e.message); }
  }
);

// ── Start ───────────────────────────────────────────────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
