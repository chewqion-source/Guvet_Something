const {chromium} = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const p = await browser.newPage({viewport:{width:1120,height:920}});
    p.setDefaultTimeout(7000);
    p.on('pageerror', e=>console.error(e.message));
    const live = process.env.GUVET_URL;
    await p.addInitScript(()=>{
      const ctx = CanvasRenderingContext2D.prototype;
      const write = ctx.fillText, clear = ctx.fillRect;
      ctx.fillRect = function(...args){window.lines=[];return clear.apply(this,args)};
      ctx.fillText = function(...args){window.lines.push(args[0]);return write.apply(this,args)};
    });
    if (live) {
      await p.goto(live);
      await p.fill('#user','admin');
      await p.fill('#pass',fs.readFileSync(process.env.GUVET_PASSWORD_FILE,'utf8').trim());
      await p.click('button');
    } else {
      await p.route('https://local.test/**', route=>{
        const path = new URL(route.request().url()).pathname;
        return route.fulfill({path: path === '/' ? 'index.html' : path.slice(1)});
      });
      await p.goto('https://local.test/');
    }
    await p.waitForSelector('#file:enabled',{state:'attached'});
    let requests = 0;
    p.on('request',r=>{if(r.url().startsWith('http')) requests++});
    const file = process.argv[2], output = process.argv[3];
    async function check(path) {
      await p.setInputFiles('#file:enabled',path);
      await p.waitForSelector('#save:visible');
      const result = await p.textContent('#preview');
      assert.match(result,/社交 > 职场 > 户外/);
      assert.match(result,/矩阵穿搭 > 多色穿搭 > 开箱测评-矩阵 > 户外穿搭\/旅行 > 开箱测评\/好物口播/);
    }
    await check(file);
    await p.waitForSelector('#png:visible');
    const lines = await p.evaluate(()=>window.lines);
    fs.writeFileSync(output+'.json',JSON.stringify(lines));
    assert.equal(lines.filter(x=>x.startsWith('【')).length,25);
    assert.ok(lines.includes('淘宝星河GMV：¥388,789,596.77'));
    const png = p.waitForEvent('download');
    await p.click('#png');
    await (await png).saveAs(output+'.board.png');
    await p.selectOption('#order','score');
    assert.equal(await p.evaluate(()=>window.lines.filter(x=>x.startsWith('【'))[3]),'【矩阵穿搭】');
    await p.selectOption('#order','source');
    const download = p.waitForEvent('download');
    await p.click('#save');
    await (await download).saveAs(output);
    await check(output);
    const inputs = p.locator('input[type=number]');
    await inputs.nth(4).fill('100');
    assert.equal(await p.isVisible('#save'),false);
    await inputs.nth(5).fill('0');
    await p.waitForSelector('#save:visible');
    assert.match(await p.textContent('#preview'),/多色穿搭 > 矩阵穿搭/);
    await p.click('#reset');
    await p.waitForSelector('#save:visible');
    assert.match(await p.textContent('#preview'),/矩阵穿搭 > 多色穿搭/);
    await p.screenshot({path:output+'.png',fullPage:true});
    await p.setInputFiles('#file:enabled',{name:'bad.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from('bad')});
    await p.waitForSelector('#status:visible');
    assert.equal(await p.isVisible('#save'),false);
    assert.equal(requests,0);
    if (process.argv[4]) {
      const multi = process.argv[4];
      await p.setInputFiles('#file:enabled',multi);
      await p.waitForSelector('#png:visible');
      await p.waitForSelector('#save:visible');
      assert.equal(await p.locator('#preview b').count(),6);
      for (const [name,count] of [['机能',23],['先锋',21]]) {
        await p.selectOption('#product',name);
        await p.waitForSelector('#png:visible');
        assert.equal(await p.evaluate(()=>window.lines.filter(x=>x.startsWith('【')).length),count);
        const pic = p.waitForEvent('download');
        await p.click('#png');
        await (await pic).saveAs(output+'.'+name+'.png');
      }
      const dl = p.waitForEvent('download');
      await p.click('#save');
      await (await dl).saveAs(output+'.multi.xlsx');
      await p.setInputFiles('#file:enabled',output+'.multi.xlsx');
      await p.waitForSelector('#save:visible');
      assert.equal(await p.locator('#preview b').count(),6);
      const third = await p.evaluate(async()=>{
        const doc = current.doc.cloneNode(true);
        const data = all(doc,"sheetData")[0];
        const rows = all(data,"row");
        const block = rows.slice(8,23).map(r=>r.cloneNode(true));
        const cell = all(block[1],"c")[1];
        cell.setAttribute("t","str");
        all(cell,"v")[0].textContent = "三级场景";
        data.insertBefore(block[0],rows[23]);
        for(const r of block.slice(1)) data.insertBefore(r,rows[23]);
        const groups = await sections(current.zip,readRows(doc,await xml(current.zip,"xl/sharedStrings.xml")));
        return groups.flatMap(fn=>fn([[30,30,20,20],[70,30]])).map(r=>[r.key,r.names]);
      });
      assert.equal(third.length,8);
      assert.equal(third[4][0],"三级场景");
      assert.equal(third[4][1],third[2][1]);
      assert.equal(third[5][1],third[3][1]);
      console.log("PASS two products and three scene levels");
    }
    if(live) await p.click('nav button');
    console.log('PASS import, ranking, download, reimport, weights, reset, invalid file, no workbook requests');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
