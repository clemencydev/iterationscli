import { HELP_SECTIONS } from "@/lib/alpha";
import { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { LoginHandler, LogoutHandler, RegisterHandler, SettingHandler } from "./handlers/auth/handlers";
import { TerminalContextValue } from "@/types/terminal";
import { Dispatch, SetStateAction } from "react";
import { SCHEMES } from "@/lib/themes";
import { NEED_KINDS } from "@/lib/features";

export type CommandName =
  | "workspace"
  | "help"
  | "auth"
// | "settings"

export type CommandArguement = {
  name: string;
  descriprion: string;
  /** Fixed choices offered by tab-completion. */
  values?: string[];
  /** Live list offered by tab-completion (task, column, label, checkpoint, proposal). */
  source?: string;
}

export type CommandHandlerProps = { terminalState: TerminalContextValue, setTerminalState:  Dispatch<SetStateAction<TerminalContextValue>>, router?: AppRouterInstance, checkSession?: () => void };
export type CommandHandler = (props: CommandHandlerProps) => void;

export type Command = {
  name: string;
  usage: string;
  auth_required: boolean;
  icon?: string;
  handler?: CommandHandler,
  args?: CommandArguement[];
  sub_commands?: Record<string, Command>;
}

export const Commands: Record<CommandName, Command> = {
  workspace: {
    name: "workspace",
    usage: "Open the alpha workspace",
    auth_required: false,
    handler: ({ router, setTerminalState }) => {
      setTerminalState(prev => ({ ...prev, active: false }));
      router?.push("/alpha");
    },
  },
  auth: {
    name: "auth",
    usage: "Used for sign-up/sign-in/sign-out of user accounts",
    auth_required: false, 
    sub_commands: {
      register: {
        name: "register",
        usage: "Used for creating an account",
        auth_required: false, 
        args: [{ name: "username", descriprion: "<value>" }, { name: "password", descriprion: "<password>" }],
        handler: RegisterHandler
      },
      login: {
        name: "login",
        usage: "Used for logging into an account",
        auth_required: false, 
        args: [{ name: "username", descriprion: "<value>" }, { name: "password", descriprion: "<password>" }],
        handler: LoginHandler
      },
      logout: {
        name: "logout",
        usage: "Used for logging out of an account",
        auth_required: false, 
        handler: LogoutHandler
      },
      settings: {
        name: "settings",
        usage: "Used for changing account information",
        auth_required: true, 
        handler: SettingHandler
      }
    }
  },
  help: {
    name: "help",
    usage: "Lists the usage associated with a command",
    auth_required: false, 
  },
}

// The alpha workspace terminal (lib/alpha.ts `execute`) described in the same
// shape, so lib/completion.ts can complete commands, subcommands and arguments.
const VIEW_NAMES = ["terminal", "board", "whiteboard", "features", "scene", "assets", "tables", "files", "annotate", "latex", "stats", "inbox", "history", "settings"];
const THEME_NAMES = ["list", "default", ...SCHEMES.map((scheme) => scheme.id), "phosphor", "amber", "violet"];
const text = (name: string): CommandArguement => ({ name, descriprion: `"${name}"` });
const task: CommandArguement = { name: "ticket-id", descriprion: "<ticket-id>", source: "task" };
const column: CommandArguement = { name: "column", descriprion: '"Column"', source: "column" };
const label: CommandArguement = { name: "label", descriprion: '"Label"', source: "label" };
const file: CommandArguement = { name: "file-id", descriprion: "<file-id>", source: "file" };
const folder: CommandArguement = { name: "folder", descriprion: '"Folder"', source: "folder" };
const node: CommandArguement = { name: "node", descriprion: '"Node"', source: "node" };
const hex = (reset = true): CommandArguement =>
  reset ? { name: "color", descriprion: "#hex|reset", values: ["reset"] } : { name: "color", descriprion: "[#hex]" };
const feature: CommandArguement = { name: "feature", descriprion: '"Feature"', source: "feature" };
const scene: CommandArguement = { name: "scene", descriprion: '"Scene"', source: "scene" };
const table: CommandArguement = { name: "table", descriprion: '"Table"', source: "table" };
const item: CommandArguement = { name: "item", descriprion: "<item number>" };
const local = (name: string, usage: string, args?: CommandArguement[]): Command =>
  ({ name, usage, auth_required: false, args });
const group = (name: string, usage: string, commands: Command[]): Command => ({
  name,
  usage,
  auth_required: false,
  sub_commands: Object.fromEntries(commands.map((c) => [c.name, c])),
});

export const WorkspaceCommands: Record<string, Command> = {
  project: group("project", "Set up a project", [
    local("new", "Folders, labels, a feature map and a document to plan in", [
      text("name"),
      { name: "kind", descriprion: "[general|app|2d|3d]", values: ["general", "app", "2d", "3d"] },
    ]),
  ]),
  game: group("game", "Set up a game", [
    local("new", "A project set up for a game, with a table of enemies", [
      text("name"),
      { name: "kind", descriprion: "[2d|3d]", values: ["2d", "3d"] },
    ]),
  ]),
  feature: group("feature", "The feature map: what the project is made of", [
    local("list", "Every feature in build order, with what is in its way"),
    local("next", "What can be started now, and what is waiting"),
    local("new", "Put a feature on the map", [text("name")]),
    local("show", "Print a feature", [feature]),
    local("after", "Say a feature needs another one first", [feature, feature]),
    local("free", "Say it no longer needs the other one", [feature, feature]),
    local("ticket", "Add a new or existing ticket to a feature", [feature, text("title or ticket ID")]),
    local("need", "Say which file a feature needs", [
      feature,
      { name: "kind", descriprion: "<kind>", values: NEED_KINDS },
      text("what it is"),
    ]),
    local("fill", "Fill a need with a file", [feature, text("what it is"), file]),
    local("done", "Call a feature done", [feature]),
    local("reopen", "Take that back", [feature]),
    local("rename", "Rename a feature", [feature, text("new name")]),
    local("delete", "Take a feature off the map", [feature]),
  ]),
  asset: group("asset", "Models, sprites, textures and sounds", [
    local("list", "List game assets", [
      { name: "type", descriprion: "[type]", values: ["model", "sprite", "texture", "sound"] },
    ]),
    local("open", "Open an asset in its viewer", [file]),
  ]),
  sound: group("sound", "Sound groups that play a different sound each time", [
    local("list", "List sound groups"),
    local("new", "Make a group, from a folder of sounds if you name one", [text("name"), folder]),
    local("delete", "Delete a group (its files stay)", [
      { name: "group", descriprion: '"Group"', source: "soundgroup" },
    ]),
  ]),
  scene: group("scene", "Levels blocked out in the scene builder", [
    local("list", "List scenes"),
    local("new", "Start a scene", [text("name")]),
    local("open", "Open a scene", [scene]),
    local("add", "Add a shape, or a model or picture by file ID", [
      scene,
      {
        name: "what",
        descriprion: "<shape or file-id>",
        values: ["box", "ramp", "cylinder", "sphere", "floor", "marker"],
      },
      text("name"),
    ]),
    local("delete", "Delete a scene", [scene]),
  ]),
  table: group("table", "Tables of numbers: prices, stats, a budget", [
    local("list", "List tables"),
    local("new", "Start a table", [text("name")]),
    local("show", "Print a table with its formulas worked out", [table]),
    local("open", "Open a table", [table]),
    local("export", "Download a table", [
      table,
      { name: "format", descriprion: "[json|csv]", values: ["json", "csv"] },
    ]),
    local("delete", "Delete a table", [table]),
  ]),
  ticket: group("ticket", "Create and manage tickets", [
    local("new", "Create a ticket", [text("title")]),
    local("list", "List every ticket"),
    local("show", "Print a ticket", [task]),
    local("open", "Open a ticket beside this view", [task]),
    local("rename", "Rename a ticket", [task, text("new title")]),
    local("describe", "Write a ticket's description", [task, text("text")]),
    local("comment", "Add a comment to a ticket", [task, text("text")]),
    local("done", "Mark a ticket complete", [task]),
    local("reopen", "Reopen a completed ticket", [task]),
    local("move", "Move a ticket to a column", [task, column]),
    local("submit", "Mark a ticket submitted", [task]),
    local("delete", "Delete a ticket", [task]),
  ]),
  column: group("column", "Manage board columns", [
    local("list", "List columns"),
    local("new", "Add a column", [text("name")]),
    local("rename", "Rename a column", [column, text("new name")]),
    local("delete", "Delete a column", [column]),
    local("color", "Color of the column's completion bar", [column, hex()]),
    local("done", "Whether moving a ticket there completes it", [
      column,
      { name: "setting", descriprion: "on|off", values: ["on", "off"] },
    ]),
  ]),
  check: group("check", "Checklist inside a ticket", [
    local("list", "Print a ticket's checklist", [task]),
    local("add", "Add a step to a ticket", [task, text("step")]),
    local("done", "Tick a step", [task, item]),
    local("undo", "Untick a step", [task, item]),
    local("remove", "Remove a step", [task, item]),
  ]),
  node: group("node", "Nodes that combine the completion of columns", [
    local("list", "List nodes with their combined completion"),
    local("new", "Create a node connected to columns", [text("name"), column, column, column]),
    local("connect", "Connect a node to a column", [node, column, column]),
    local("disconnect", "Disconnect a node from a column", [node, column]),
    local("color", "Color of the node's bar", [node, hex()]),
    local("rename", "Rename a node", [node, text("new name")]),
    local("delete", "Delete a node", [node]),
  ]),
  progress: local("progress", "Every column's completion with each ticket's share"),
  explorer: local("explorer", "Open the floating file explorer"),
  files: local("files", "Open Files, or search every folder with a filter", [text("filter")]),
  folder: group("folder", "Folders in the file explorer", [
    local("list", "List folders"),
    local("new", "Create a folder", [text("name"), hex(false), folder]),
    local("color", "Color a folder", [folder, hex()]),
    local("rename", "Rename a folder", [folder, text("new name")]),
    local("ticket", "Make a folder a ticket's folder", [
      folder,
      { name: "ticket-id", descriprion: "<ticket-id>|none", source: "task" },
    ]),
    local("delete", "Delete a folder (its contents move up)", [folder]),
  ]),
  tex: group("tex", "LaTeX documents", [
    local("templates", "List the templates a document can start from"),
    local("new", "Start a document from a template", [
      text("name"),
      { name: "template", descriprion: "[template]", source: "template" },
    ]),
    local("list", "List documents and their files"),
    local("open", "Open a document or file in the LaTeX editor", [
      { name: "document", descriprion: "<file-id or document>", source: "texfile" },
    ]),
  ]),
  file: group("file", "Files in the explorer", [
    local("list", "List files"),
    local("current", "Show the file or clip open in Annotate"),
    local("open", "Open a file in Annotate", [file]),
    local("tie", "Tie a file (or current Annotate file) to a ticket", [file, task]),
    local("untie", "Untie a file (or current Annotate file) from a ticket", [file, task]),
    local("download", "Download a file (or current Annotate file)", [
      file,
      { name: "format", descriprion: "[file|csv|edl|srt]", values: ["file", "csv", "edl", "srt"] },
    ]),
    local("move", "Move a file to a folder (/ is the top level)", [file, folder]),
    local("rename", "Rename a file", [file, text("new name")]),
    local("delete", "Delete a file", [file]),
  ]),
  clip: group("clip", "Current file or video clip open in Annotate", [
    local("current", "Show the current file and its clips"),
    local("tie", "Tie the current file to a ticket", [task]),
    local("untie", "Untie the current file from a ticket", [task]),
    local("download", "Download the current file or export (file|csv|edl|srt)", [
      { name: "format", descriprion: "[file|csv|edl|srt]", values: ["file", "csv", "edl", "srt"] },
    ]),
    local("whiteboard", "Place the current file on the whiteboard"),
  ]),
  label: group("label", "Create, color and attach labels", [
    local("list", "List labels"),
    local("new", "Create a label", [
      text("name"),
      { name: "scope", descriprion: "global|local", values: ["global", "local"] },
      { name: "color", descriprion: "[#hex]" },
    ]),
    local("add", "Attach a label to a ticket", [task, label]),
    local("color", "Change a label's color", [label, { name: "color", descriprion: "#hex" }]),
  ]),
  wb: group("wb", "Whiteboard", [
    group("add", "Add an item to the whiteboard", [
      local("sticky", "Sticky note", [text("text")]),
      local("text", "Free text", [text("text")]),
      local("document", "Rich-text document", [text("text")]),
      local("kanban", "Board"),
      local("arrow", "Arrow", [text("label")]),
      local("link", "Ticket link node", [task]),
      local("file", "A file from the explorer", [file]),
    ]),
    local("list", "List whiteboard items, arrows and drawings with their IDs"),
    local("name", "Name a drawing (a group of pen strokes)", [
      { name: "drawing-id", descriprion: "<drawing-id>", source: "drawing" },
      text("name"),
    ]),
  ]),
  link: local("link", "Connect two whiteboard items with an arrow", [
    { name: "from", descriprion: "<from-id>", source: "object" },
    { name: "to", descriprion: "<to-id>", source: "object" },
    {
      name: "style",
      descriprion: "[directed|undirected|both|reverse]",
      values: ["directed", "undirected", "both", "reverse"],
    },
    text("label"),
  ]),
  unlink: local("unlink", "Remove the connection between two whiteboard items", [
    { name: "a", descriprion: "<id>", source: "object" },
    { name: "b", descriprion: "<id>", source: "object" },
  ]),
  ends: local("ends", "Change what an arrow draws at each end", [
    { name: "arrow-id", descriprion: "<arrow-id>", source: "arrow" },
    {
      name: "start",
      descriprion: "<start>",
      values: ["none", "arrow", "dot", "diamond", "directed", "undirected", "both", "reverse"],
    },
    { name: "end", descriprion: "<end>", values: ["none", "arrow", "dot", "diamond"] },
  ]),
  board: local("board", "Print the board: columns and their tickets"),
  ls: local("ls", "Print the board (same as board)"),
  find: local("find", "Search ticket titles", [text("text")]),
  stats: local("stats", "Progress at a glance"),
  log: local("log", "List restore points"),
  inbox: local("inbox", "List incoming proposals"),
  cd: local("cd", "Go to a view", [{ name: "view", descriprion: "<view>", values: VIEW_NAMES }]),
  tab: local("tab", "Open or switch tabs", [{ name: "view", descriprion: "<view>", values: [...VIEW_NAMES,"next","prev","close","new"] }]),
  vsplit: local("vsplit", "Split side by side (no view: ask what to open)", [
    { name: "view", descriprion: "[view]", values: VIEW_NAMES },
  ]),
  hsplit: local("hsplit", "Split top and bottom (no view: ask what to open)", [
    { name: "view", descriprion: "[view]", values: VIEW_NAMES },
  ]),
  split: local("split", "Same as vsplit; split off closes the other panes", [
    { name: "view", descriprion: "<view>|off", values: [...VIEW_NAMES, "off"] },
  ]),
  close: local("close", "Close the pane showing a view", [
    { name: "view", descriprion: "<view>", values: VIEW_NAMES },
  ]),
  only: local("only", "Close every pane but this one"),
  undo: local("undo", "Undo the last change (Ctrl+Z)"),
  redo: local("redo", "Redo what was undone (Ctrl+Shift+Z)"),
  theme: local("theme", "Switch the site theme (a terminal color scheme)", [
    { name: "theme", descriprion: "<theme>", values: THEME_NAMES },
  ]),
  confetti: local("confetti", "Confetti when a ticket or anything reaches 100%", [
    { name: "setting", descriprion: "[on|off|toggle|test]", values: ["on", "off", "toggle", "test"] },
  ]),
  checkpoint: local("checkpoint", "Save a named restore point", [text("description")]),
  revert: local("revert", "Restore a checkpoint (asks Y/N)", [
    { name: "checkpoint-id", descriprion: "<checkpoint-id>", source: "checkpoint" },
  ]),
  merge: local("merge", "Merge an incoming proposal (asks Y/N)", [
    { name: "proposal-id", descriprion: "<proposal-id>", source: "proposal" },
  ]),
  shell: local("shell", "Change how this terminal looks", [
    { name: "shell", descriprion: "auto|powershell|bash|zsh", values: ["auto", "powershell", "bash", "zsh"] },
  ]),
  history: local("history", "List the commands you ran"),
  pwd: local("pwd", "Print where you are"),
  whoami: local("whoami", "Print who you are"),
  clear: local("clear", "Clear the terminal output"),
  cls: local("cls", "Clear the terminal output"),
  share: local("share", "Switch workspace, or work in one together"),
  exit: local("exit", "Close the terminal window"),
  help: local("help", "List the help sections, or print one", [
    { name: "section", descriprion: "[section]", values: [...Object.keys(HELP_SECTIONS), "all"] },
  ]),
};
