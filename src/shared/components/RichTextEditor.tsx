import {
  Bold,
  ChevronDown,
  Code2,
  Highlighter,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  MoreHorizontal,
  Quote,
  RemoveFormatting,
  Strikethrough,
  Underline,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@shared/utils/cn";

export interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

const HIGHLIGHT_COLORS = [
  { label: "Jaune", value: "#FEF08A" },
  { label: "Vert", value: "#BBF7D0" },
  { label: "Bleu", value: "#BFDBFE" },
  { label: "Rose", value: "#FBCFE8" },
  { label: "Orange", value: "#FED7AA" },
  { label: "Violet", value: "#DDD6FE" },
  { label: "Gris", value: "#E2E8F0" },
];

const TEXT_COLORS = [
  "#EF4444",
  "#F97316",
  "#EAB308",
  "#10B981",
  "#0EA5E9",
  "#3B82F6",
  "#6366F1",
  "#A855F7",
  "#EC4899",
  "#64748B",
];

const FONT_SIZES = [
  { key: "small", cmdVal: "2" },
  { key: "normal", cmdVal: "3" },
  { key: "large", cmdVal: "4" },
  { key: "xlarge", cmdVal: "5" },
] as const;

const ALLOWED_TAGS = new Set([
  "P",
  "BR",
  "DIV",
  "SPAN",
  "STRONG",
  "B",
  "EM",
  "I",
  "U",
  "S",
  "STRIKE",
  "DEL",
  "UL",
  "OL",
  "LI",
  "BLOCKQUOTE",
  "PRE",
  "CODE",
  "A",
  "H1",
  "H2",
  "H3",
  "HR",
  "FONT",
]);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function legacyMarkdownToHtml(raw: string): string {
  if (!raw.trim()) return "";
  // Déjà du HTML issu de l'éditeur enrichi
  if (/<(p|div|br|strong|b|em|i|u|s|ul|ol|li|h[1-3]|blockquote|pre|code|span|a|font|hr)\b/i.test(raw)) {
    return raw;
  }
  const lines = raw.split(/\r?\n/);
  return lines
    .map((line) => {
      const escaped = escapeHtml(line)
        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
        .replace(/\*(.+?)\*/g, "<em>$1</em>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");
      if (line.startsWith("### ")) return `<h3>${escaped.slice(4)}</h3>`;
      if (line.startsWith("## ")) return `<h2>${escaped.slice(3)}</h2>`;
      if (line.startsWith("# ")) return `<h1>${escaped.slice(2)}</h1>`;
      if (line.startsWith("> ")) return `<blockquote>${escaped.slice(2)}</blockquote>`;
      return escaped ? `<p>${escaped}</p>` : "<p><br></p>";
    })
    .join("");
}

export function sanitizeRichHtml(html: string): string {
  if (typeof document === "undefined") return html;
  const template = document.createElement("template");
  template.innerHTML = html;

  const cleanNode = (node: Node): void => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (!ALLOWED_TAGS.has(el.tagName)) {
          if (el.tagName === "SCRIPT" || el.tagName === "STYLE") {
            el.remove();
          } else {
            const frag = document.createDocumentFragment();
            while (el.firstChild) frag.appendChild(el.firstChild);
            el.replaceWith(frag);
            cleanNode(node);
          }
          continue;
        }
        // Filtrer les attributs autorisés
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name === "href" && el.tagName === "A") {
            const val = attr.value.trim();
            if (!/^(https?:|mailto:)/i.test(val)) {
              el.removeAttribute(attr.name);
            } else {
              el.setAttribute("target", "_blank");
              el.setAttribute("rel", "noopener noreferrer");
            }
          } else if (name === "style") {
            const safeParts: string[] = [];
            if (el.style.color) safeParts.push(`color:${el.style.color}`);
            if (el.style.backgroundColor) {
              safeParts.push(`background-color:${el.style.backgroundColor}`);
            }
            if (el.style.fontSize) safeParts.push(`font-size:${el.style.fontSize}`);
            if (safeParts.length > 0) {
              el.setAttribute("style", safeParts.join(";"));
            } else {
              el.removeAttribute("style");
            }
          } else if (
            (name === "color" || name === "size") &&
            el.tagName === "FONT"
          ) {
            // autorisé
          } else if (name === "target" || name === "rel") {
            // autorisé sur A
          } else {
            el.removeAttribute(attr.name);
          }
        }
        cleanNode(el);
      }
    }
  };

  cleanNode(template.content);
  return template.innerHTML;
}

type OpenMenu = "highlight" | "color" | "size" | "heading" | "link" | "more" | null;

export function RichTextEditor({
  value,
  onChange,
  onBlur,
  placeholder,
  disabled = false,
  className,
}: RichTextEditorProps) {
  const { t } = useTranslation();
  const editorRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastHtmlRef = useRef<string>("");

  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [linkUrl, setLinkUrl] = useState("https://");

  // Synchronise les mises à jour externes (changement de tâche, navigation ‹ / ›)
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const normalized = sanitizeRichHtml(legacyMarkdownToHtml(value));
    if (normalized !== lastHtmlRef.current && el.innerHTML !== normalized) {
      el.innerHTML = normalized;
      lastHtmlRef.current = normalized;
    }
  }, [value]);

  // Fermeture des menus déroulants sur clic extérieur ou Échap
  useEffect(() => {
    if (!openMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpenMenu(null);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [openMenu]);

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const emitCurrent = () => {
    const el = editorRef.current;
    if (!el) return;
    const isEmpty = el.innerText.trim() === "" && !el.querySelector("hr");
    const sanitized = isEmpty ? "" : sanitizeRichHtml(el.innerHTML);
    lastHtmlRef.current = sanitized;
    onChange(sanitized);
    return sanitized;
  };

  const exec = (command: string, val?: string) => {
    if (disabled) return;
    restoreSelection();
    document.execCommand(command, false, val);
    emitCurrent();
    setOpenMenu(null);
  };

  const insertInlineCode = () => {
    if (disabled) return;
    restoreSelection();
    const sel = window.getSelection();
    const selectedText = sel?.toString() ?? "";
    if (selectedText) {
      document.execCommand(
        "insertHTML",
        false,
        `<code>${escapeHtml(selectedText)}</code>`,
      );
    } else {
      document.execCommand("insertHTML", false, "<code>code</code>");
    }
    emitCurrent();
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    if (!trimmed || !/^(https?:|mailto:)/i.test(trimmed)) {
      setOpenMenu(null);
      return;
    }
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.isCollapsed) {
      document.execCommand(
        "insertHTML",
        false,
        `<a href="${escapeHtml(trimmed)}" target="_blank" rel="noopener noreferrer">${escapeHtml(trimmed)}</a>`,
      );
    } else {
      document.execCommand("createLink", false, trimmed);
    }
    emitCurrent();
    setLinkUrl("https://");
    setOpenMenu(null);
  };

  const toggleMenu = (menu: OpenMenu) => {
    saveSelection();
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  const toolBtn =
    "inline-flex h-7 items-center justify-center rounded-md px-1.5 text-text-secondary transition-colors hover:bg-bg-tertiary hover:text-text-primary disabled:opacity-40 cursor-pointer";

  return (
    <div
      className={cn(
        "overflow-visible rounded-xl border border-border-default bg-bg-primary focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20",
        disabled && "opacity-75",
        className,
      )}
    >
      {!disabled ? (
        <div
          ref={toolbarRef}
          className="relative flex flex-wrap items-center gap-0.5 border-b border-border-default bg-bg-secondary/70 px-2 py-1.5 rounded-t-xl"
        >
          {/* Groupe 1 : Gras, Italique, Souligné, Barré */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("bold")}
            title={t("richText.bold")}
            className={toolBtn}
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("italic")}
            title={t("richText.italic")}
            className={toolBtn}
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("underline")}
            title={t("richText.underline")}
            className={toolBtn}
          >
            <Underline className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("strikeThrough")}
            title={t("richText.strike")}
            className={toolBtn}
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-border-default" />

          {/* Groupe 2 : Listes */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("insertUnorderedList")}
            title={t("richText.bulletList")}
            className={toolBtn}
          >
            <List className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("insertOrderedList")}
            title={t("richText.numberedList")}
            className={toolBtn}
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-4 w-px bg-border-default" />

          {/* Groupe 3 : Surlignage, Couleur texte, Taille, Style */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleMenu("highlight")}
              title={t("richText.highlight")}
              className={cn(toolBtn, "gap-0.5")}
            >
              <Highlighter className="h-3.5 w-3.5" />
              <ChevronDown className="h-2.5 w-2.5 opacity-70" />
            </button>
            {openMenu === "highlight" ? (
              <div className="absolute left-0 top-8 z-30 w-44 rounded-lg border border-border-default bg-bg-elevated p-2 shadow-lg">
                <div className="flex flex-wrap gap-1.5">
                  {HIGHLIGHT_COLORS.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => exec("hiliteColor", c.value)}
                      title={c.label}
                      className="h-5 w-5 rounded border border-black/15 cursor-pointer hover:scale-110 transition-transform"
                      style={{ backgroundColor: c.value }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => exec("hiliteColor", "transparent")}
                  className="mt-2 w-full rounded px-2 py-1 text-left text-[11px] text-text-secondary hover:bg-bg-secondary cursor-pointer"
                >
                  {t("richText.noHighlight")}
                </button>
              </div>
            ) : null}
          </div>

          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleMenu("color")}
              title={t("richText.textColor")}
              className={cn(toolBtn, "gap-0.5")}
            >
              <span className="flex flex-col items-center leading-none">
                <span className="text-[11px] font-bold">A</span>
                <span className="mt-[1px] h-[2px] w-3 rounded-full bg-brand-500" />
              </span>
              <ChevronDown className="h-2.5 w-2.5 opacity-70" />
            </button>
            {openMenu === "color" ? (
              <div className="absolute left-0 top-8 z-30 w-44 rounded-lg border border-border-default bg-bg-elevated p-2 shadow-lg">
                <div className="grid grid-cols-5 gap-1.5">
                  {TEXT_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => exec("foreColor", color)}
                      className="h-5 w-5 rounded-full border border-black/15 cursor-pointer hover:scale-110 transition-transform"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => exec("removeFormat")}
                  className="mt-2 w-full rounded px-2 py-1 text-left text-[11px] text-text-secondary hover:bg-bg-secondary cursor-pointer"
                >
                  {t("richText.defaultColor")}
                </button>
              </div>
            ) : null}
          </div>

          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleMenu("size")}
              title={t("richText.fontSize")}
              className={cn(toolBtn, "gap-0.5 text-[11px] font-semibold")}
            >
              <span>AA</span>
              <ChevronDown className="h-2.5 w-2.5 opacity-70" />
            </button>
            {openMenu === "size" ? (
              <div className="absolute left-0 top-8 z-30 w-32 rounded-lg border border-border-default bg-bg-elevated py-1 shadow-lg">
                {FONT_SIZES.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => exec("fontSize", s.cmdVal)}
                    className="block w-full px-3 py-1.5 text-left text-xs text-text-primary hover:bg-bg-secondary cursor-pointer"
                  >
                    {t(`richText.size.${s.key}`)}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleMenu("heading")}
              title={t("richText.style")}
              className={cn(toolBtn, "gap-0.5 text-xs font-serif font-semibold")}
            >
              <span>T</span>
              <ChevronDown className="h-2.5 w-2.5 opacity-70" />
            </button>
            {openMenu === "heading" ? (
              <div className="absolute left-0 top-8 z-30 w-36 rounded-lg border border-border-default bg-bg-elevated py-1 shadow-lg">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => exec("formatBlock", "P")}
                  className="block w-full px-3 py-1.5 text-left text-xs text-text-primary hover:bg-bg-secondary cursor-pointer"
                >
                  {t("richText.paragraph")}
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => exec("formatBlock", "H1")}
                  className="block w-full px-3 py-1.5 text-left text-sm font-bold text-text-primary hover:bg-bg-secondary cursor-pointer"
                >
                  {t("richText.heading1")}
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => exec("formatBlock", "H2")}
                  className="block w-full px-3 py-1.5 text-left text-xs font-bold text-text-primary hover:bg-bg-secondary cursor-pointer"
                >
                  {t("richText.heading2")}
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => exec("formatBlock", "H3")}
                  className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-text-primary hover:bg-bg-secondary cursor-pointer"
                >
                  {t("richText.heading3")}
                </button>
              </div>
            ) : null}
          </div>

          <span className="mx-1 h-4 w-px bg-border-default" />

          {/* Groupe 4 : Citation, Lien, Code, Plus */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec("formatBlock", "BLOCKQUOTE")}
            title={t("richText.quote")}
            className={toolBtn}
          >
            <Quote className="h-3.5 w-3.5" />
          </button>

          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleMenu("link")}
              title={t("richText.link")}
              className={toolBtn}
            >
              <Link2 className="h-3.5 w-3.5" />
            </button>
            {openMenu === "link" ? (
              <div className="absolute right-0 top-8 z-30 flex w-64 items-center gap-1.5 rounded-lg border border-border-default bg-bg-elevated p-2 shadow-lg">
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      applyLink();
                    }
                  }}
                  placeholder="https://..."
                  className="h-7 flex-1 rounded border border-border-default bg-bg-primary px-2 text-xs text-text-primary outline-none focus:border-brand-500"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={applyLink}
                  className="h-7 rounded bg-brand-600 px-2 text-xs font-medium text-white hover:bg-brand-700 cursor-pointer"
                >
                  OK
                </button>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={insertInlineCode}
            title={t("richText.code")}
            className={toolBtn}
          >
            <Code2 className="h-3.5 w-3.5" />
          </button>

          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => toggleMenu("more")}
              title={t("richText.more")}
              className={toolBtn}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            {openMenu === "more" ? (
              <div className="absolute right-0 top-8 z-30 w-44 rounded-lg border border-border-default bg-bg-elevated py-1 shadow-lg">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => exec("insertHorizontalRule")}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-text-primary hover:bg-bg-secondary cursor-pointer"
                >
                  <Minus className="h-3.5 w-3.5 text-text-muted" />
                  {t("richText.horizontalRule")}
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => exec("removeFormat")}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-text-primary hover:bg-bg-secondary cursor-pointer"
                >
                  <RemoveFormatting className="h-3.5 w-3.5 text-text-muted" />
                  {t("richText.clearFormatting")}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <div
        ref={editorRef}
        contentEditable={!disabled}
        suppressContentEditableWarning
        data-placeholder={placeholder ?? t("richText.placeholder")}
        onInput={() => {
          emitCurrent();
        }}
        onBlur={() => {
          const sanitized = emitCurrent() ?? "";
          onBlur?.(sanitized);
        }}
        className={cn(
          "nexus-richtext min-h-[110px] max-h-[320px] overflow-y-auto px-3 py-2.5 text-sm leading-relaxed text-text-primary outline-none",
          "empty:before:pointer-events-none empty:before:text-text-muted empty:before:content-[attr(data-placeholder)]",
        )}
      />
    </div>
  );
}
