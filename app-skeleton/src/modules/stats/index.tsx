// 统计模块入口：外壳通过 import.meta.glob 自动发现，无需改中央注册文件。
import { createStatsModuleDefinition } from './module-definition';
import StatsPage from './StatsPage';

const statsModule = createStatsModuleDefinition(StatsPage);

export default statsModule;
