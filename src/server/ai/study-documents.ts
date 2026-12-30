import { unzipSync } from "fflate";
import { XMLParser } from "fast-xml-parser";
import sharp from "sharp";
import { posix } from "node:path";
import { rasterizePdfToImages } from "@/domain/ai/pdf-rasterizer";
import { STUDY_MAX_SLIDES, STUDY_MAX_IMAGES, STUDY_MAX_IMAGE_PIXELS } from "@/domain/study-limits";
import type { IntelligenceImage } from "./intelligence-gateway";

export type StudySource = { text: string; images: IntelligenceImage[]; limitations: string[]; labels?: string[] };
const MAX_TEXT = 100_000;
const images = new Map([["png", "image/png"], ["jpg", "image/jpeg"], ["jpeg", "image/jpeg"], ["webp", "image/webp"]]);
const textDecoder = new TextDecoder("utf-8", { fatal: true });
const parser = new XMLParser({ ignoreAttributes: false, processEntities: false });
const orderedParser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, processEntities: false });

function xml(bytes: Uint8Array, ordered = false) {
  const text = textDecoder.decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error("UNSAFE_DOCUMENT");
  return (ordered ? orderedParser : parser).parse(text);
}

function officeText(node: unknown): string {
  if (Array.isArray(node)) return node.map(officeText).join("");
  if (typeof node !== "object" || node === null) return "";
  return Object.entries(node).map(([key, value]) => {
    if (["a:t", "w:t", "m:t", "c:v"].includes(key)) {
      return Array.isArray(value) ? value.map(item => typeof item === "object" && item !== null ? String(item["#text"] ?? "") : "").join("") + " " : "";
    }
    return officeText(value) + (["a:p", "w:p", "w:tr"].includes(key) ? "\n" : "");
  }).join("");
}

export async function readStudyDocument(file: File, signal: AbortSignal, maxBytes = 3_000_000): Promise<StudySource> {
  signal.throwIfAborted();
  if (!file.size || file.size > maxBytes) throw new Error("FILE_SIZE");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const result: StudySource = { text: "", images: [], limitations: [], labels: [] };
  const imageSlides = new Map<string, string[]>();
  if (images.has(extension)) {
    const mime = images.get(extension)!;
    const valid = mime === "image/png" ? Buffer.from(bytes.subarray(0, 8)).toString("hex") === "89504e470d0a1a0a" :
      mime === "image/jpeg" ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 :
        Buffer.from(bytes.subarray(0, 4)).toString() === "RIFF" && Buffer.from(bytes.subarray(8, 12)).toString() === "WEBP";
    if (!valid) throw new Error("FILE_FORMAT");
    result.images.push({ mimeType: mime, data: Buffer.from(bytes).toString("base64"), label: "Uploaded image" });
  } else if (extension === "pdf") {
    if (!Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from("%PDF-"))) throw new Error("FILE_FORMAT");
    const pages = await rasterizePdfToImages(bytes, { signal });
    result.images = pages.map(page => ({ mimeType: page.mimeType, data: Buffer.from(page.bytes).toString("base64"), label: `Page ${page.pageNumber}` }));
    result.labels = result.images.map(image => image.label);
  } else if (extension === "txt") {
    result.text = textDecoder.decode(bytes);
    if (result.text.includes("\0")) throw new Error("FILE_FORMAT");
  } else if (extension === "docx" || extension === "pptx") {
    let total = 0;
    let count = 0;
    const entries = unzipSync(bytes, { filter: entry => {
      total += entry.originalSize; count++;
      if (total > 20_000_000 || count > 400 || entry.originalSize > 8_000_000) throw new Error("DOCUMENT_TOO_LARGE");
      return true;
    } });
    if (entries["word/vbaProject.bin"] || entries["ppt/vbaProject.bin"]) throw new Error("FILE_FORMAT");
    const parts: Array<{ name: string; label: string }> = [];
    if (extension === "docx") {
      if (!entries["word/document.xml"]) throw new Error("FILE_FORMAT");
      parts.push({ name: "word/document.xml", label: "Document (page numbers unavailable)" });
    } else {
      if (!entries["ppt/presentation.xml"] || !entries["ppt/_rels/presentation.xml.rels"]) throw new Error("FILE_FORMAT");
      const presentation = xml(entries["ppt/presentation.xml"]);
      const relationships = xml(entries["ppt/_rels/presentation.xml.rels"]).Relationships?.Relationship ?? [];
      const relations = Array.isArray(relationships) ? relationships : [relationships];
      const slideIds = presentation["p:presentation"]?.["p:sldIdLst"]?.["p:sldId"] ?? [];
      const slides = Array.isArray(slideIds) ? slideIds : [slideIds];
      if (!slides.length || slides.length > STUDY_MAX_SLIDES) throw new Error("SLIDE_LIMIT");
      slides.forEach((slide, index) => {
        const target = relations.find(item => item["@_Id"] === slide["@_r:id"])?.["@_Target"];
        if (typeof target !== "string" || !/^slides\/[^/]+\.xml$/.test(target)) throw new Error("FILE_FORMAT");
        parts.push({ name: "ppt/" + target, label: `Slide ${index + 1}` });
        const rels = entries[`ppt/slides/_rels/${posix.basename(target)}.rels`];
        if (rels) {
          const values = xml(rels).Relationships?.Relationship ?? [];
          for (const relation of Array.isArray(values) ? values : [values]) {
            if (relation["@_TargetMode"] === "External" || typeof relation["@_Target"] !== "string") continue;
            const name = posix.normalize(posix.join("ppt/slides", relation["@_Target"]));
            if (!name.startsWith("ppt/media/")) continue;
            imageSlides.set(name, [...(imageSlides.get(name) ?? []), `Slide ${index + 1}`]);
          }
        }
      });
    }
    for (const part of parts) {
      signal.throwIfAborted();
      if (!entries[part.name]) throw new Error("FILE_FORMAT");
      result.text += `\n[${part.label}]\n${officeText(xml(entries[part.name], true))}`;
      result.labels!.push(part.label);
    }
    for (const [name, entry] of Object.entries(entries)) {
      if (/\/(notesSlides|charts)\/.+\.xml$/.test(name)) {
        result.text += `\n[Supplement ${name}]\n${officeText(xml(entry, true))}`;
        result.labels!.push(`Supplement ${name}`);
      }
      if (!/^(word|ppt)\/media\//.test(name)) continue;
      const mime = images.get(name.split(".").pop()?.toLowerCase() ?? "");
      if (!mime) throw new Error("UNSUPPORTED_EMBEDDED_IMAGE");
      const slides = imageSlides.get(name);
      const label = slides?.length ? `${slides.join(", ")} — Embedded illustration ${name}` : `Embedded illustration ${name} (page association unavailable)`;
      result.images.push({ mimeType: mime, data: Buffer.from(entry).toString("base64"), label });
      if (!slides?.length) result.labels!.push(label);
    }
    result.limitations.push("تم استخراج النصوص والصور المضمّنة. تنسيق Office وتخطيط الرسوم والأشكال ليس عرضًا مرئيًا كاملًا. صدّر الملف إلى PDF عند أهمية التخطيط أو ربط الصورة بالسلايد.");
  } else throw new Error("FILE_FORMAT");
  if (result.text.length > MAX_TEXT || result.images.length > STUDY_MAX_IMAGES ||
    result.images.reduce((size, image) => size + image.data.length, 0) > 14_000_000) throw new Error("DOCUMENT_TOO_LARGE");
  if (!result.text.trim() && !result.images.length) throw new Error("EMPTY_DOCUMENT");
  let pixels = 0;
  for (const image of result.images) {
    signal.throwIfAborted();
    // Metadata only: retain every original image byte and reject decompression bombs.
    const metadata = await sharp(Buffer.from(image.data, "base64"), { limitInputPixels: STUDY_MAX_IMAGE_PIXELS }).metadata();
    const expected = image.mimeType.split("/")[1];
    if (metadata.format !== expected || !metadata.width || !metadata.height || (metadata.pages ?? 1) > 1) throw new Error("FILE_FORMAT");
    pixels += metadata.width * metadata.height;
    if (pixels > STUDY_MAX_IMAGE_PIXELS) throw new Error("DOCUMENT_TOO_LARGE");
    image.width = metadata.width;
    image.height = metadata.height;
  }
  if (!result.labels!.length) result.labels = result.images.map(image => image.label);
  return result;
}
