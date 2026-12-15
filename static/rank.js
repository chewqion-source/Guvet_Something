"use strict";
const el = id => document.getElementById(id);
const all = (node, tag) => Array.from(node.getElementsByTagNameNS("*", tag));
const attr = (node, name) => node?.getAttribute(name);
const clean = text => text.replace(/\s+/g, "").normalize("NFKC").toUpperCase();
const fail = message => { throw new Error(message); };

async function xml(zip, path) {
  const part = zip.file(path);
  if (!part) fail("未找到工作表，请用 Excel 另存为 .xlsx 后重试。");
  const raw = await part.async("string");
  if (/<!DOCTYPE/i.test(raw)) fail("不支持此文件结构。");
  const doc = new DOMParser().parseFromString(raw, "application/xml");
  if (all(doc, "parsererror").length) fail("无法读取工作簿，请检查文件格式。");
  return doc;
}

function readRows(doc, strings) {
  const text = node => all(node, "t").map(t => t.textContent).join("");
  const lookup = strings ? all(strings, "si").map(text) : [];
  return all(all(doc, "sheetData")[0], "row").map(row => {
    const cells = new Map();
    for (const cell of all(row, "c")) {
      const col = attr(cell, "r").replace(/\d/g, "");
      const type = attr(cell, "t");
      const v = all(cell, "v")[0]?.textContent ?? "";
      const value = type === "s" ? lookup[v] : type === "inlineStr" ? text(cell) : v;
      cells.set(col, {cell, value: (value ?? "").trim()});
    }
    return {num: attr(row, "r"), cells};
  });
}

// Both image and workbook imports classify by the dimension column.
function sceneKey(text) {
  return /^(?:第?(?:[零〇一二三四五六七八九十百千万两]+|[1-9]\d*)级)?场景$/.test(clean(text));
}
function sceneLabel(key) {
  return key === "场景" ? "场景表现" : "场景表现（"+key+"）";
}

function section(rows, header, end, heading, key, style) {
  const scene = sceneKey(key);
  const label = scene ? sceneLabel(key) : "内容类型表现";
  const metrics = scene ? ["GMV","ROI","I+TI","CPTI"] : ["GMV","ROI"];
  const columns = [...rows[header].cells].map(([col, c]) => [col, clean(c.value)]);
  const keyCol = columns.find(([, name]) => name === key)[0];
  const spuCol = columns.find(([, name]) => name === "SPU")?.[0];
  const cols = metrics.map(metric => {
    const found = columns.find(([, name]) => name === "淘宝星河" + metric)
      ?? columns.find(([, name]) => name === metric);
    if (!found) fail(label + "缺少 " + metric + " 列。");
    return found[0];
  });
  const buckets = new Map();
  let spu = "";
  for (const row of rows.slice(header+1, end)) {
    const name = row.cells.get(keyCol)?.value;
    const product = row.cells.get(spuCol)?.value;
    if (/^(合计|总计|小计|汇总)$/.test(name || product)) continue;
    if (product) spu = product;
    if (!name) continue;
    if (spuCol && !spu) fail("第" + row.num + "行缺少 SPU。");
    const nums = cols.map((col, i) => {
      const raw = row.cells.get(col)?.value.replace(/[,¥￥\s]/g, "") || "";
      const num = raw.endsWith("%") ? Number(raw.slice(0,-1))/100 : Number(raw);
      if (!raw || !Number.isFinite(num) || (metrics[i] === "CPTI" && num < 0))
        fail(col + row.num + " 的 " + metrics[i] + " 无有效数值，请检查数据或在 Excel 中重算并保存。");
      return num;
    });
    if (!buckets.has(spu)) buckets.set(spu, []);
    buckets.get(spu).push({name, nums, row});
  }
  if (!buckets.size) fail(label + "没有可排序的数据。");
  const groups = [...buckets].map(([product, items]) => {
    const bases = metrics.map((metric, i) => {
      const data = items.map(item => item.nums[i]);
      return metric === "CPTI" ? Math.min(...data) : Math.max(...data.map(Math.abs));
    });
    return weights => {
      const ranked = items.map(({name, nums, row}) => ({
        name, row, score: nums.reduce((sum, x, i) => {
          const part = metrics[i] === "CPTI" ? (x === 0 ? 1 : bases[i]/x) : (bases[i] ? x/bases[i] : 0);
          return sum + weights[i]*part;
        }, 0)
      })).sort((a,b) => b.score - a.score);
      const names = ranked.slice(0, scene ? ranked.length : 5).map(x => x.name).join(" > ");
      return {label, key, scene, product, names, ranked, items, columns};
    };
  });
  const cell = heading.cell;
  const prefix = heading.value.split(/[:：]/)[0];
  const title = scene ? (prefix.match(/^(?:[①-⑳]|\d+[.、]?)?\s*/)[0] + label) : prefix;
  const make = tag => cell.ownerDocument.createElementNS(cell.namespaceURI, tag);
  return weights => {
    const results = groups.map(fn => fn(weights[scene ? 0 : 1]));
    const line = title + "：" + results.map(r => (r.product ? "【"+r.product+"】" : " ") + r.names).join("\n");
    if (line.length > 32767) fail("排名文字超过 Excel 单元格长度上限。");
    if (style) {
      cell.setAttribute("s",style);
      const height = line.split("\n").reduce((h,l) => h+Math.ceil(l.replace(/[^\x00-\xff]/g,"xx").length/120)*23,0);
      cell.parentNode.setAttribute("ht",String(Math.min(409,height)));
      cell.parentNode.setAttribute("customHeight","1");
    }
    cell.setAttribute("t", "inlineStr");
    const is = make("is"), t = make("t");
    t.textContent = line;
    is.append(t);
    cell.replaceChildren(is);
    return results;
  };
}

async function sections(zip, rows) {
  const blocks = [];
  let heading;
  rows.forEach((row,i) => {
    const cells = [...row.cells.values()];
    const title = cells.find(c=>/^(?:[①-⑳]|\d+[.、]?)?\s*(?:(?:第?[零〇一二三四五六七八九十百千万两0-9０-９]+级)?场景|内容类型)表现(?:[（(][^）)]*[）)])?\s*[:：]/.test(c.value));
    if (title) {
      if (blocks.length) blocks.at(-1).end = i;
      heading = title;
      return;
    }
    const key = cells.map(c=>clean(c.value)).find(v=>sceneKey(v)||v==="内容类型");
    if (key && heading) {
      blocks.push({header:i, heading, key, end:rows.length});
      heading = null;
    }
  });
  if (!blocks.some(b=>sceneKey(b.key)))
    fail("请检查首张表的场景表现标题及场景层级表头。");
  const multi = blocks.length > 2 || blocks.some(b=>[...rows[b.header].cells.values()].some(c=>clean(c.value)==="SPU"));
  const styles = multi ? await xml(zip,"xl/styles.xml") : null;
  const groups = blocks.map(b=>{
    let style;
    if (styles) {
      const list = all(styles,"cellXfs")[0];
      const xf = list.children[Number(attr(b.heading.cell,"s") || 0)].cloneNode(true);
      const alignment = all(xf,"alignment")[0] || styles.createElementNS(xf.namespaceURI,"alignment");
      alignment.setAttribute("wrapText","1");
      alignment.setAttribute("vertical","center");
      if (!alignment.parentNode) xf.insertBefore(alignment,xf.firstChild);
      xf.setAttribute("applyAlignment","1");
      style = String([...list.children].findIndex(x=>x.isEqualNode(xf)));
      if (style === "-1") {
        style = String(list.children.length);
        list.append(xf);
        list.setAttribute("count",String(list.children.length));
      }
    }
    return section(rows,b.header,b.end,b.heading,b.key,style);
  });
  if (styles) zip.file("xl/styles.xml",new XMLSerializer().serializeToString(styles));
  return groups;
}

async function openBook(file) {
  if (!/\.xlsx$/i.test(file.name) || file.size > 20*1024*1024) fail("请选择 20 MB 以内的 .xlsx 文件。");
  const zip = await JSZip.loadAsync(file).catch(() => fail("无法打开，请使用未加密的 .xlsx 文件。"));
  const workbook = await xml(zip, "xl/workbook.xml");
  const first = all(workbook, "sheet")[0];
  const id = Array.from(first?.attributes ?? []).find(a => a.localName === "id")?.value;
  const rels = await xml(zip, "xl/_rels/workbook.xml.rels");
  const target = attr(all(rels,"Relationship").find(r => attr(r,"Id") === id), "Target");
  if (!target) fail("找不到首张工作表。");
  const path = new URL(target, "https://local.invalid/xl/workbook.xml").pathname.slice(1);
  const doc = await xml(zip, path);
  const shared = "xl/sharedStrings.xml";
  const rows = readRows(doc, zip.file(shared) ? await xml(zip, shared) : null);
  const groups = await sections(zip, rows);
  return {zip, doc, path, groups, sheet:attr(first,"name"), name: file.name.slice(0,-5) + "-加权排序.xlsx"};
}

let current, version = 0, url;
function clearResult() {
  clearBoard();
  if (url) URL.revokeObjectURL(url);
  el("save").hidden = el("result").hidden = true;
  el("save").removeAttribute("href");
  el("status").textContent = "";
}
async function calculate() {
  if (!current) return;
  const stamp = ++version;
  clearResult();
  try {
    const weights = [...document.querySelectorAll("fieldset")].map(field => {
      const w = [...field.querySelectorAll("input")].map(input => input.valueAsNumber);
      if (w.some(x => !Number.isFinite(x) || x < 0 || x > 100) || Math.abs(w.reduce((a,b)=>a+b)-100)>1e-7)
        fail("请填写 0 到 100 之间的权重，每组相加应为 100%。");
      return w;
    });
    const {zip, doc, path, groups, name} = current;
    el("preview").replaceChildren();
    current.results = groups.flatMap(group => group(weights));
    for (const result of current.results) {
      const b = document.createElement("b");
      b.textContent = result.label + (result.product ? " · "+result.product : "");
      el("preview").append(b, result.names);
    }
    el("result").hidden = false;
    const picker = el("product");
    if (!picker.options.length) {
      for (const p of new Set(current.results.map(r=>r.product)))
        picker.add(new Option(p || "全部",p));
    }
    picker.parentElement.hidden = picker.options.length < 2;
    drawBoard();
    zip.file(path, new XMLSerializer().serializeToString(doc));
    const blob = await zip.generateAsync({type:"blob", compression:"DEFLATE",
      mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    if (stamp !== version) return;
    el("save").href = url = URL.createObjectURL(blob);
    el("save").download = name;
    el("save").hidden = false;
  } catch (e) {
    if (stamp === version) el("status").textContent = e.message;
  }
}
async function select(file, fromImage=false) {
  if (!file) return;
  if (!fromImage) resetImages();
  const stamp = ++version;
  current = null;
  clearResult();
  el("name").textContent = file.name;
  el("status").textContent = "正在读取工作簿…";
  try {
    const book = await openBook(file);
    if (stamp !== version) return;
    book.fromImage = fromImage;
    current = book;
    el("product").replaceChildren();
    el("heading").value = fromImage ? "种草" : book.sheet + "-种草";
    calculate();
  } catch (e) {
    if (stamp === version) el("status").textContent = e.message;
  }
}
el("name").textContent = typeof JSZip === "undefined" ? "加载失败，请刷新页面" : "点击选择或拖入 Excel 文件";
el("file").disabled = typeof JSZip === "undefined";
el("file").onchange = e => { select(e.target.files[0]); e.target.value = ""; };
el("drop").ondragover = e => {e.preventDefault(); el("drop").classList.add("active");};
el("drop").ondragleave = () => el("drop").classList.remove("active");
el("drop").ondrop = e => {e.preventDefault(); el("drop").classList.remove("active"); select(e.dataTransfer.files[0]);};
el("weights").oninput = calculate;
el("reset").onclick = () => { el("weights").reset(); calculate(); };
