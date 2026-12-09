import { Fragment, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

function math(value: string, displayMode = false) {
  try {
    const html = katex.renderToString(value, {
      displayMode,
      trust: false,
      maxExpand: 100,
      maxSize: 12,
    });
    return (
      <span
        className={displayMode ? "practice-display-math" : undefined}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  } catch {
    return <code>{value}</code>;
  }
}

function inline(source: string): ReactNode[] {
  return source
    .split(
      /(\$[^$\n]+\$|\\\([^\n]+?\\\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g,
    )
    .map((part, i) => {
      if (i % 2 === 0) return part;
      let content: ReactNode;
      if (part.startsWith("$")) content = math(part.slice(1, -1));
      else if (part.startsWith("\\(")) content = math(part.slice(2, -2));
      else if (part.startsWith("**"))
        content = <strong>{part.slice(2, -2)}</strong>;
      else if (part.startsWith("*")) content = <em>{part.slice(1, -1)}</em>;
      else content = <code>{part.slice(1, -1)}</code>;
      return <Fragment key={i}>{content}</Fragment>;
    });
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
const tableSeparator = (line: string) =>
  line.includes("|") && cells(line).every((cell) => /^:?-{3,}:?$/.test(cell));
const list = /^\s*(?:([-*+])|(\d+)[.)])\s+(.+)$/;
export function PracticeContent({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index],
      key = index++;
    if (!line.trim()) continue;
    if (
      line.includes("|") &&
      index < lines.length &&
      tableSeparator(lines[index])
    ) {
      const headers = cells(line),
        rows: string[][] = [];
      index++;
      while (
        index < lines.length &&
        lines[index].includes("|") &&
        lines[index].trim()
      )
        rows.push(cells(lines[index++]));
      blocks.push(
        <div
          className="practice-table"
          key={key}
          tabIndex={0}
          aria-label="Tabel soal"
        >
          <table>
            <thead>
              <tr>
                {headers.map((cell, i) => (
                  <th scope="col" key={i}>
                    {inline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {headers.map((_, j) => (
                    <td key={j}>{inline(row[j] || "")}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const first = list.exec(line);
    if (first) {
      const ordered = !!first[2],
        items = [first[3]];
      while (index < lines.length) {
        const next = list.exec(lines[index]);
        if (!next || !!next[2] !== ordered) break;
        items.push(next[3]);
        index++;
      }
      const Tag = ordered ? "ol" : "ul";
      blocks.push(
        <Tag key={key} start={ordered ? Number(first[2]) : undefined}>
          {items.map((item, i) => (
            <li key={i}>{inline(item)}</li>
          ))}
        </Tag>,
      );
      continue;
    }
    const start = line.trimStart();
    const opening = start.startsWith("$$")
      ? "$$"
      : start.startsWith("\\[")
        ? "\\["
        : null;
    if (opening) {
      const closing = opening === "$$" ? "$$" : "\\]";
      let value = start.slice(2);
      while (!value.trimEnd().endsWith(closing) && index < lines.length)
        value += "\n" + lines[index++];
      blocks.push(
        <div key={key}>
          {value.trimEnd().endsWith(closing)
            ? math(value.trimEnd().slice(0, -2), true)
            : line + "\n" + value}
        </div>,
      );
    } else {
      const heading = /^(#{1,4})\s+(.+)$/.exec(line);
      if (heading)
        blocks.push(
          <p className="practice-content-heading" key={key}>
            <strong>{inline(heading[2])}</strong>
          </p>,
        );
      else blocks.push(<p key={key}>{inline(line)}</p>);
    }
  }
  return <div className="practice-content">{blocks}</div>;
}
