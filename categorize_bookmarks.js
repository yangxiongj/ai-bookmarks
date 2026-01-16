/**
 * @file categorize_bookmarks.js
 * @description 使用 AI 对书签进行分类
 * 
 * 30 并发，每次传 10 个 title 让 AI 分类
 * 分类结果写入 bookmarks.json 的 category 字段
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
require('dotenv').config();

// AI API 配置 (与项目中 aiScheduler.js 保持一致)
const AI_API_URL = process.env.AI_API_URL || 'https://deepseek.aipromax.cn';
const AI_API_KEY = process.env.AI_API_KEY || '';
const AI_MODEL = process.env.AI_MODEL || 'deepseek-chat';

// 测试模式
const TEST_MODE = process.env.TEST_MODE === 'true';
const TEST_LIMIT = parseInt(process.env.TEST_LIMIT) || 10;

// 并发配置
const MAX_CONCURRENCY = 30;
const BATCH_SIZE = 10;

// 文件路径
const BOOKMARKS_FILE = 'bookmarks.json';
const STRUCTURE_FILE = 'bookmarks_structure.json';

// 读取分类结构
function loadStructure() {
    const data = fs.readFileSync(STRUCTURE_FILE, 'utf8');
    return JSON.parse(data);
}

// 读取书签
function loadBookmarks() {
    const data = fs.readFileSync(BOOKMARKS_FILE, 'utf8');
    return JSON.parse(data);
}

// 保存书签
function saveBookmarks(bookmarks) {
    fs.writeFileSync(BOOKMARKS_FILE, JSON.stringify(bookmarks, null, 2), 'utf8');
}

// 生成分类路径列表
function getCategoryPaths(obj, prefix = '') {
    const paths = [];
    for (const key in obj) {
        const currentPath = prefix ? `${prefix}/${key}` : key;
        if (typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
            paths.push(currentPath);
            paths.push(...getCategoryPaths(obj[key], currentPath));
        }
    }
    return paths;
}

// 调用 AI API
async function callAI(prompt) {
    return new Promise((resolve, reject) => {
        const apiUrl = AI_API_URL.endsWith('/') ? AI_API_URL : AI_API_URL + '/';
        const fullUrl = new URL('v1/chat/completions', apiUrl);
        
        const requestBody = JSON.stringify({
            model: AI_MODEL,
            messages: [{ role: 'user', content: prompt }],
            stream: false,
            temperature: 0.3
        });
        
        const options = {
            hostname: fullUrl.hostname,
            port: fullUrl.port || (fullUrl.protocol === 'https:' ? 443 : 80),
            path: fullUrl.pathname,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${AI_API_KEY}`,
                'Content-Length': Buffer.byteLength(requestBody)
            },
            timeout: 60000
        };
        
        const protocol = fullUrl.protocol === 'https:' ? https : http;
        
        const req = protocol.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    if (json.choices && json.choices[0] && json.choices[0].message) {
                        resolve(json.choices[0].message.content);
                    } else if (json.error) {
                        reject(new Error(json.error.message || 'API Error'));
                    } else {
                        reject(new Error('Invalid response: ' + data.slice(0, 200)));
                    }
                } catch (e) {
                    reject(new Error('Failed to parse response: ' + data.slice(0, 200)));
                }
            });
        });
        
        req.on('error', reject);
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('Request timeout'));
        });
        req.write(requestBody);
        req.end();
    });
}

// 并发控制器
async function runWithConcurrency(tasks, maxConcurrency) {
    const results = [];
    const executing = new Set();
    
    for (const task of tasks) {
        const promise = task().then(result => {
            executing.delete(promise);
            return result;
        }).catch(err => {
            executing.delete(promise);
            return { error: err.message };
        });
        executing.add(promise);
        results.push(promise);
        
        if (executing.size >= maxConcurrency) {
            await Promise.race(executing);
        }
    }
    
    return Promise.all(results);
}

// 构建分类提示词
function buildPrompt(titles, categoryPaths) {
    const categoriesStr = categoryPaths.join('\n');
    const titlesStr = titles.map((t, i) => `${i + 1}. ${t}`).join('\n');
    
    return `你是一个书签分类专家。请根据以下书签标题，为每个书签选择最合适的分类路径。

可用的分类路径：
${categoriesStr}

需要分类的书签标题：
${titlesStr}

请严格按照以下 JSON 格式返回结果，不要有任何其他内容：
[
  {"index": 1, "category": "书签栏/开发技术/Java生态/Spring全家桶"},
  {"index": 2, "category": "书签栏/AI工具/AI对话/ChatGPT"}
]

注意：
1. index 对应上面的序号
2. 如果提供分类路径不满足需求，可以新建一个类似的。如果无法确定分类，使用 "书签栏/其他/待整理"
3. 只返回 JSON 数组，不要有其他文字`;
}

// 解析 AI 返回的分类结果
function parseCategories(response, batchSize) {
    try {
        // 尝试提取 JSON 数组
        const jsonMatch = response.match(/\[[\s\S]*\]/);
        if (!jsonMatch) {
            console.error('无法从响应中提取 JSON:', response.slice(0, 200));
            return null;
        }
        
        const result = JSON.parse(jsonMatch[0]);
        if (!Array.isArray(result)) {
            return null;
        }
        
        // 转换为 index -> category 的映射
        const categoryMap = {};
        for (const item of result) {
            if (item.index && item.category) {
                categoryMap[item.index] = item.category;
            }
        }
        return categoryMap;
    } catch (e) {
        console.error('解析分类结果失败:', e.message);
        return null;
    }
}

// 主函数
async function main() {
    console.log('=== 书签 AI 分类工具 ===\n');
    
    // 检查 API Key
    if (!AI_API_KEY) {
        console.error('错误: 请设置环境变量 AI_API_KEY');
        console.log('示例: set AI_API_KEY=your_api_key && node categorize_bookmarks.js');
        process.exit(1);
    }
    
    // 加载数据
    console.log('加载书签数据...');
    const bookmarks = loadBookmarks();
    console.log(`共 ${bookmarks.length} 个书签\n`);
    
    console.log('加载分类结构...');
    const structure = loadStructure();
    const categoryPaths = getCategoryPaths(structure);
    console.log(`共 ${categoryPaths.length} 个分类路径\n`);
    
    // 过滤出未分类的书签
    let uncategorized = bookmarks.filter(b => !b.category);
    
    if (TEST_MODE) {
        uncategorized = uncategorized.slice(0, TEST_LIMIT);
        console.log(`[测试模式] 只处理前 ${TEST_LIMIT} 个书签`);
    }
    console.log(`未分类书签: ${uncategorized.length} 个\n`);
    
    if (uncategorized.length === 0) {
        console.log('所有书签已分类完成！');
        return;
    }
    
    // 分批处理
    const batches = [];
    for (let i = 0; i < uncategorized.length; i += BATCH_SIZE) {
        batches.push(uncategorized.slice(i, i + BATCH_SIZE));
    }
    
    console.log(`分成 ${batches.length} 批，每批 ${BATCH_SIZE} 个`);
    console.log(`并发数: ${MAX_CONCURRENCY}\n`);
    
    // 创建任务
    let completed = 0;
    let failed = 0;
    
    const tasks = batches.map((batch, batchIndex) => async () => {
        const titles = batch.map(b => b.title);
        const prompt = buildPrompt(titles, categoryPaths);
        
        try {
            const response = await callAI(prompt);
            const categoryMap = parseCategories(response, batch.length);
            
            if (categoryMap) {
                // 更新书签分类
                for (let i = 0; i < batch.length; i++) {
                    const category = categoryMap[i + 1];
                    if (category) {
                        batch[i].category = category;
                        completed++;
                    } else {
                        batch[i].category = '书签栏/其他/待整理';
                        completed++;
                    }
                }
                console.log(`批次 ${batchIndex + 1}/${batches.length} 完成`);
            } else {
                // 分类失败，标记为待整理
                for (const bookmark of batch) {
                    bookmark.category = '书签栏/其他/待整理';
                }
                failed += batch.length;
                console.log(`批次 ${batchIndex + 1}/${batches.length} 解析失败，标记为待整理`);
            }
            
            return { success: true, batchIndex };
        } catch (error) {
            // 请求失败，标记为待整理
            for (const bookmark of batch) {
                bookmark.category = '书签栏/其他/待整理';
            }
            failed += batch.length;
            console.error(`批次 ${batchIndex + 1}/${batches.length} 请求失败:`, error.message);
            return { success: false, batchIndex, error: error.message };
        }
    });
    
    // 执行任务
    console.log('开始 AI 分类...\n');
    const startTime = Date.now();
    
    await runWithConcurrency(tasks, MAX_CONCURRENCY);
    
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    
    // 保存结果
    console.log('\n保存结果...');
    saveBookmarks(bookmarks);
    
    // 统计
    const categorized = bookmarks.filter(b => b.category).length;
    console.log('\n=== 完成 ===');
    console.log(`耗时: ${elapsed} 秒`);
    console.log(`已分类: ${categorized}/${bookmarks.length}`);
    console.log(`本次成功: ${completed}`);
    console.log(`本次失败: ${failed}`);
}

main().catch(console.error);
