import { describe, expect, it } from "vitest";
import { ERROR_CODES, LOCALES } from "@/contracts/santa";
import { dictionaries, fmt, plural } from "@/i18n";

type Tree = { [key: string]: string | Tree };

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[`${prefix}${key}`, value] as [string, string]] : leaves(value, `${prefix}${key}.`),
  );
}

const keySet = (tree: Tree) => leaves(tree).map(([k]) => k).sort();
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe("dictionaries", () => {
  const ru = dictionaries.ru as unknown as Tree;

  it.each(LOCALES.filter((l) => l !== "ru"))("%s has exactly the same keys as ru", (locale) => {
    expect(keySet(dictionaries[locale] as unknown as Tree)).toEqual(keySet(ru));
  });

  it.each(LOCALES)("%s has no empty strings", (locale) => {
    const empty = leaves(dictionaries[locale] as unknown as Tree).filter(([, v]) => v.trim() === "");
    expect(empty).toEqual([]);
  });

  it.each(LOCALES)("%s translates every contract error code", (locale) => {
    for (const code of ERROR_CODES) {
      expect(dictionaries[locale].errors[code], `${locale}.errors.${code}`).toBeTruthy();
    }
    expect(Object.keys(dictionaries[locale].errors).sort()).toEqual([...ERROR_CODES].sort());
  });

  it.each(LOCALES.filter((l) => l !== "ru"))("%s uses the same placeholders as ru", (locale) => {
    const other = new Map(leaves(dictionaries[locale] as unknown as Tree));
    for (const [key, value] of leaves(ru)) {
      expect(placeholders(other.get(key) ?? ""), key).toEqual(placeholders(value));
    }
  });

  it("Romanian uses comma-below ș/ț, not the cedilla forms", () => {
    const text = leaves(dictionaries.ro as unknown as Tree)
      .map(([, v]) => v)
      .join(" ");
    expect(text).not.toMatch(/[şţŞŢ]/);
  });
});

describe("fmt and plural", () => {
  it("fills placeholders and leaves unknown ones", () => {
    expect(fmt("{a} and {b}", { a: "X" })).toBe("X and {b}");
  });

  it("picks Russian plural forms", () => {
    const forms = dictionaries.ru.participant.joined;
    expect(plural("ru", forms, 1)).toBe("1 участник присоединился");
    expect(plural("ru", forms, 3)).toBe("3 участника присоединились");
    expect(plural("ru", forms, 5)).toBe("5 участников присоединились");
    expect(plural("ru", forms, 21)).toBe("21 участник присоединился");
  });

  it("picks Romanian plural forms", () => {
    const forms = dictionaries.ro.participant.joined;
    expect(plural("ro", forms, 1)).toBe("1 participant s-a alăturat");
    expect(plural("ro", forms, 4)).toBe("4 participanți s-au alăturat");
    expect(plural("ro", forms, 20)).toBe("20 de participanți s-au alăturat");
  });
});
