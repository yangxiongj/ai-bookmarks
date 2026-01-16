require('dotenv').config();
const fs = require('fs');
const dns = require('dns');
const http = require('http');
const https = require('https');
const { URL } = require('url');

// 代理配置 (从环境变量读取)
const PROXY_HOST = process.env.PROXY_HOST || '';
const PROXY_PORT = process.env.PROXY_PORT || '';
const PROXY_USER = process.env.PROXY_USER || '';
const PROXY_PASSWORD = process.env.PROXY_PASSWORD || '';

// 是否使用代理
const USE_PROXY = PROXY_HOST && PROXY_PORT;

// 检测配置
const CHECK_TIMEOUT = parseInt(process.env.CHECK_TIMEOUT) || 15000;
const CHECK_CONCURRENCY = parseInt(process.env.CHECK_CONCURRENCY) || 10;
const TEST_MODE = process.env.TEST_MODE === 'true';
const TEST_LIMIT = parseInt(process.env.TEST_LIMIT) || 10;

// 读取书签JSON
const bookmarks = JSON.parse(fs.readFileSync('bookmarks.json', 'utf8'));

// 提取域名
function getDomain(url) {
  try {
    const u = new URL(url);
    return u.hostname;
  } catch {
    return url;
  }
}

// 去重：每个域名只检测一次
function deduplicateByDomain(items) {
  const seen = new Set();
  const unique = [];
  const skipped = [];
  
  for (const item of items) {
    const domain = getDomain(item.url);
    if (!seen.has(domain)) {
      seen.add(domain);
      unique.push(item);
    } else {
      skipped.push(item);
    }
  }
  return { unique, skipped };
}

// 通过阿里 DoH 检测域名
function checkWithAliDns(domain, timeout = 10000) {
  return new Promise((resolve) => {
    const url = `https://dns.alidns.com/resolve?name=${domain}&type=A`;
    
    const req = https.get(url, { timeout }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          // Status: 0 = 成功, 3 = NXDOMAIN (域名不存在)
          if (json.Status === 0 && json.Answer && json.Answer.length > 0) {
            const ip = json.Answer.find(a => a.type === 1)?.data;
            resolve({ status: 'ok', ip: ip || 'resolved' });
          } else if (json.Status === 3) {
            resolve({ status: 'error', reason: '域名不存在 (NXDOMAIN)' });
          } else {
            resolve({ status: 'error', reason: `DNS状态码: ${json.Status}` });
          }
        } catch (e) {
          resolve({ status: 'error', reason: '解析响应失败' });
        }
      });
    });

    req.on('error', (err) => {
      resolve({ status: 'error', reason: err.message });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({ status: 'timeout', reason: '请求超时' });
    });
  });
}

// 通过代理测试URL
function checkUrlWithProxy(url, timeout = 15000) {
  return new Promise((resolve) => {
    try {
      const targetUrl = new URL(url);
      const auth = Buffer.from(`${PROXY_USER}:${PROXY_PASSWORD}`).toString('base64');
      
      const options = {
        host: PROXY_HOST,
        port: PROXY_PORT,
        method: 'GET',
        path: url,
        timeout,
        headers: {
          'Host': targetUrl.host,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Proxy-Authorization': `Basic ${auth}`
        }
      };

      const req = http.request(options, (res) => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          resolve({ status: 'ok', code: res.statusCode });
        } else {
          resolve({ status: 'error', code: res.statusCode });
        }
        res.destroy();
      });

      req.on('error', (err) => {
        resolve({ status: 'error', reason: err.message });
      });

      req.on('timeout', () => {
        req.destroy();
        resolve({ status: 'timeout', reason: '请求超时' });
      });

      req.end();
    } catch (err) {
      resolve({ status: 'error', reason: err.message });
    }
  });
}

// 统一检测入口
async function checkUrl(url, timeout = CHECK_TIMEOUT) {
  // 跳过localhost和内网地址
  if (url.includes('localhost') || url.includes('127.0.0.1') || /192\.168\.\d+\.\d+/.test(url) || /100\.64\.\d+\.\d+/.test(url)) {
    return { url, status: 'skipped', reason: '本地/内网地址' };
  }

  if (USE_PROXY) {
    const result = await checkUrlWithProxy(url, timeout);
    return { url, ...result };
  } else {
    // 无代理时使用阿里 DoH 检测
    const domain = getDomain(url);
    const result = await checkWithAliDns(domain, timeout);
    return { url, ...result };
  }
}


// 并发控制
async function checkWithConcurrency(items, concurrency = CHECK_CONCURRENCY) {
  const results = [];
  const failed = [];
  let index = 0;
  let completed = 0;
  const total = items.length;

  async function worker() {
    while (index < items.length) {
      const current = index++;
      const item = items[current];
      const result = await checkUrl(item.url);
      result.title = item.title;
      result.domain = getDomain(item.url);
      results.push(result);
      completed++;
      
      process.stdout.write(`\r检测进度: ${completed}/${total} (${Math.round(completed/total*100)}%)`);
      
      if (result.status !== 'ok' && result.status !== 'skipped') {
        failed.push(result);
      }
      
      // 阿里 DoH 限流保护
      if (!USE_PROXY) {
        await new Promise(r => setTimeout(r, 50));
      }
    }
  }

  const workers = [];
  for (let i = 0; i < concurrency; i++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  return { results, failed };
}

// 主函数
async function main() {
  console.log(`原始书签数: ${bookmarks.length}`);
  
  let { unique, skipped } = deduplicateByDomain(bookmarks);
  console.log(`去重后待检测: ${unique.length} 个域名`);
  console.log(`跳过重复域名: ${skipped.length} 个\n`);
  
  // 测试模式
  if (TEST_MODE) {
    unique = unique.slice(0, TEST_LIMIT);
    console.log(`[测试模式] 只检测前 ${TEST_LIMIT} 个域名\n`);
  }
  
  if (USE_PROXY) {
    console.log(`检测模式: 代理 (${PROXY_HOST}:${PROXY_PORT})\n`);
  } else {
    console.log(`检测模式: 阿里 DoH (无代理)\n`);
  }
  
  const startTime = Date.now();
  const { results, failed } = await checkWithConcurrency(unique);
  const duration = ((Date.now() - startTime) / 1000).toFixed(1);

  const okCount = results.filter(r => r.status === 'ok').length;
  const skipCount = results.filter(r => r.status === 'skipped').length;

  console.log(`\n\n检测完成! 耗时: ${duration}秒`);
  console.log(`域名总计: ${results.length}, 成功: ${okCount}, 失败: ${failed.length}, 跳过: ${skipCount}`);
  
  if (failed.length > 0) {
    console.log('\n========== 无法解析的域名 ==========\n');
    failed.forEach((item, i) => {
      console.log(`${i + 1}. [${item.status}] ${item.domain}`);
      console.log(`   标题: ${item.title}`);
      console.log(`   原因: ${item.reason || `HTTP ${item.code}`}\n`);
    });
  }

  // 保存结果
  fs.writeFileSync('url_check_result.json', JSON.stringify({ 
    summary: {
      totalBookmarks: bookmarks.length,
      uniqueDomains: unique.length,
      skippedDuplicates: skipped.length,
      ok: okCount,
      failed: failed.length,
      skipped: skipCount,
      mode: USE_PROXY ? 'proxy' : 'alidns-doh'
    },
    failed,
    skippedDomains: skipped.map(s => ({ domain: getDomain(s.url), title: s.title }))
  }, null, 2));
  
  console.log('\n结果已保存到 url_check_result.json');

  // 自动删除明确失效的书签
  const deadDomains = new Set();
  
  if (USE_PROXY) {
    // 代理模式：删除特定错误码和超时
    const deadCodes = [502, 521, 522, 523, 524, 530];
    for (const item of failed) {
      if (item.status === 'timeout' || deadCodes.includes(item.code)) {
        deadDomains.add(item.domain);
      }
    }
  } else {
    // DoH 模式：删除 NXDOMAIN（域名不存在）
    for (const item of failed) {
      if (item.reason && item.reason.includes('NXDOMAIN')) {
        deadDomains.add(item.domain);
      }
    }
  }

  if (deadDomains.size > 0) {
    console.log(`\n========== 自动清理失效书签 ==========`);
    console.log(`检测到 ${deadDomains.size} 个明确失效的域名`);
    
    const beforeCount = bookmarks.length;
    const cleanedBookmarks = bookmarks.filter(b => {
      const domain = getDomain(b.url);
      return !deadDomains.has(domain);
    });
    const removedCount = beforeCount - cleanedBookmarks.length;
    
    if (removedCount > 0) {
      fs.writeFileSync('bookmarks.json', JSON.stringify(cleanedBookmarks, null, 2), 'utf8');
      console.log(`已从 bookmarks.json 删除 ${removedCount} 个失效书签`);
      console.log(`剩余书签: ${cleanedBookmarks.length} 个`);
      
      console.log('\n被删除的域名:');
      [...deadDomains].forEach((d, i) => console.log(`  ${i + 1}. ${d}`));
    }
  } else {
    console.log('\n没有检测到明确失效的书签，无需清理');
  }
}

main().catch(console.error);
