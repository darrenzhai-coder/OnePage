// 精修 D3：页面懒加载骨架屏——标题条 + 卡片条 + pulse 微光。
// 替代纯文字「页面加载中…」，加载前后布局不跳动；reduced-motion 下静止（ui.css）。

export default function PageSkeleton() {
  return (
    <div className="ui-skeleton-page" aria-busy="true" aria-label="页面加载中">
      <div className="ui-skeleton ui-skeleton-title" />
      <div className="ui-skeleton ui-skeleton-card" />
      <div className="ui-skeleton ui-skeleton-card" />
      <div className="ui-skeleton ui-skeleton-card ui-skeleton-short" />
    </div>
  );
}