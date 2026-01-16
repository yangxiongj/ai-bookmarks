/**
 * @file parse_bookmarks.js
 * @description 从 Chrome 书签导出的 HTML 文件解析生成 bookmarks.json
 * 
 * 提取: url, title, icon, add_date
 */

const fs = require('fs');

const SOURCE_FILE = '源文件.html';
const OUTPUT_FILE = 'bookmarks.json';

function parseBookmarks(html) {
    const bookmarks = [];
    
    // 匹配所有 <A> 标签
    const regex = /<A\s+([^>]+)>([^<]*)<\/A>/gi;
    let match;
    
    while ((match = regex.exec(html)) !== null) {
        const attrs = match[1];
        const title = match[2].trim();
        
        // 提取 HREF
        const hrefMatch = attrs.match(/HREF="([^"]+)"/i);
        const url = hrefMatch ? hrefMatch[1] : '';
        
        // 提取 ADD_DATE
        const addDateMatch = attrs.match(/ADD_DATE="(\d+)"/i);
        const add_date = addDateMatch ? addDateMatch[1] : '';
        
        // 提取 ICON
        const iconMatch = attrs.match(/ICON="([^"]+)"/i);
        const icon = iconMatch ? iconMatch[1] : '';
        
        if (url && title) {
            bookmarks.push({
                icon,
                title,
                url,
                add_date
            });
        }
    }
    
    return bookmarks;
}

function main() {
    console.log(`读取源文件: ${SOURCE_FILE}`);
    const html = fs.readFileSync(SOURCE_FILE, 'utf8');
    
    console.log('解析书签...');
    const bookmarks = parseBookmarks(html);
    
    console.log(`解析到 ${bookmarks.length} 个书签`);
    
    // 统计
    const withIcon = bookmarks.filter(b => b.icon).length;
    const withDate = bookmarks.filter(b => b.add_date).length;
    console.log(`有图标: ${withIcon}, 有日期: ${withDate}`);
    
    // 保存
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(bookmarks, null, 2), 'utf8');
    console.log(`\n已保存到: ${OUTPUT_FILE}`);
}

main();
