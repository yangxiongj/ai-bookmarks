/**
 * @file export_bookmarks.js
 * @description 根据 bookmarks.json 生成 Chrome 书签导出 HTML 文件
 * 
 * 按 category 字段组织目录结构
 * 支持 ADD_DATE 和 LAST_MODIFIED 属性
 */

const fs = require('fs');

const BOOKMARKS_FILE = 'bookmarks.json';
const SOURCE_FILE = '源文件.html';
const OUTPUT_FILE = '导出书签.html';

// 当前时间戳（秒）
const NOW_TIMESTAMP = Math.floor(Date.now() / 1000);

// 读取书签
function loadBookmarks() {
    const data = fs.readFileSync(BOOKMARKS_FILE, 'utf8');
    return JSON.parse(data);
}

// 从源文件提取 ADD_DATE
function extractAddDates() {
    const addDateMap = {};
    try {
        const html = fs.readFileSync(SOURCE_FILE, 'utf8');
        // 匹配 <A HREF="url" ADD_DATE="timestamp"
        const regex = /<A\s+HREF="([^"]+)"[^>]*ADD_DATE="(\d+)"/gi;
        let match;
        while ((match = regex.exec(html)) !== null) {
            addDateMap[match[1]] = match[2];
        }
        console.log(`从源文件提取了 ${Object.keys(addDateMap).length} 个 ADD_DATE`);
    } catch (e) {
        console.log('未找到源文件，将使用当前时间作为 ADD_DATE');
    }
    return addDateMap;
}

// HTML 转义
function escapeHtml(str) {
    if (!str) return '';
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// 构建目录树
function buildTree(bookmarks) {
    const tree = {};
    
    for (const bookmark of bookmarks) {
        const category = bookmark.category || '书签栏/其他/待整理';
        const parts = category.split('/');
        
        let current = tree;
        for (const part of parts) {
            if (!current[part]) {
                current[part] = { __bookmarks: [], __children: {} };
            }
            current = current[part].__children;
        }
        
        // 回退到最后一级目录添加书签
        current = tree;
        for (let i = 0; i < parts.length; i++) {
            if (i === parts.length - 1) {
                current[parts[i]].__bookmarks.push(bookmark);
            } else {
                current = current[parts[i]].__children;
            }
        }
    }
    
    return tree;
}

// 生成文件夹 HTML
function generateFolderHtml(name, node, indent = 2, isToolbar = false) {
    const spaces = ' '.repeat(indent * 4);
    let html = '';
    
    const toolbarAttr = isToolbar ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
    html += `${spaces}<DT><H3 ADD_DATE="${NOW_TIMESTAMP}" LAST_MODIFIED="${NOW_TIMESTAMP}"${toolbarAttr}>${escapeHtml(name)}</H3>\n`;
    html += `${spaces}<DL><p>\n`;
    
    // 先输出子文件夹
    for (const [childName, childNode] of Object.entries(node.__children)) {
        html += generateFolderHtml(childName, childNode, indent + 1, false);
    }
    
    // 再输出书签
    for (const bookmark of node.__bookmarks) {
        const iconAttr = bookmark.icon ? ` ICON="${bookmark.icon}"` : '';
        const addDate = bookmark.add_date || NOW_TIMESTAMP;
        html += `${spaces}    <DT><A HREF="${escapeHtml(bookmark.url)}" ADD_DATE="${addDate}"${iconAttr}>${escapeHtml(bookmark.title)}</A>\n`;
    }
    
    html += `${spaces}</DL><p>\n`;
    
    return html;
}

// 生成完整 HTML
function generateHtml(tree) {
    let html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
`;

    // 遍历顶层目录
    for (const [name, node] of Object.entries(tree)) {
        const isToolbar = name === '书签栏';
        html += generateFolderHtml(name, node, 1, isToolbar);
    }

    html += `</DL><p>\n`;
    
    return html;
}

// 保存书签（更新 add_date）
function saveBookmarks(bookmarks) {
    fs.writeFileSync(BOOKMARKS_FILE, JSON.stringify(bookmarks, null, 2), 'utf8');
}

// 主函数
function main() {
    console.log('读取书签数据...');
    const bookmarks = loadBookmarks();
    console.log(`共 ${bookmarks.length} 个书签`);
    
    // 提取 ADD_DATE
    console.log('\n提取 ADD_DATE...');
    const addDateMap = extractAddDates();
    
    // 更新书签的 add_date
    let updated = 0;
    for (const bookmark of bookmarks) {
        if (!bookmark.add_date && addDateMap[bookmark.url]) {
            bookmark.add_date = addDateMap[bookmark.url];
            updated++;
        } else if (!bookmark.add_date) {
            bookmark.add_date = String(NOW_TIMESTAMP);
        }
    }
    console.log(`更新了 ${updated} 个书签的 add_date`);
    
    // 保存更新后的书签
    console.log('保存 bookmarks.json...');
    saveBookmarks(bookmarks);
    
    // 统计已分类数量
    const categorized = bookmarks.filter(b => b.category).length;
    console.log(`\n已分类: ${categorized}, 未分类: ${bookmarks.length - categorized}`);
    
    console.log('\n构建目录树...');
    const tree = buildTree(bookmarks);
    
    console.log('生成 HTML...');
    const html = generateHtml(tree);
    
    console.log(`写入文件: ${OUTPUT_FILE}`);
    fs.writeFileSync(OUTPUT_FILE, html, 'utf8');
    
    console.log('\n完成！可以在 Chrome 中导入该文件。');
}

main();
