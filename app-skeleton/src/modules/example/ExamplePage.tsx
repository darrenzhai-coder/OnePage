import { useState } from 'react';
import { getSchemaVersion } from '../../lib/db';

export default function ExamplePage() {
  const [msg, setMsg] = useState('点击按钮验证模块 → 数据层链路');
  return (
    <div>
      <h2>模块开发示例</h2>
      <p>复制本目录为 src/modules/你的模块名，修改 id 与组件即可开始。</p>
      <button onClick={async () => {
        try { setMsg('schema version = ' + (await getSchemaVersion())); }
        catch (e) { setMsg('读取失败: ' + String(e)); }
      }}>读取 schema 版本</button>
      <p>{msg}</p>
    </div>
  );
}