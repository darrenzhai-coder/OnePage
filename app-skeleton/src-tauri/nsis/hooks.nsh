; hooks.nsh —— NSIS_HOOK_PREINSTALL：把「就地覆盖升级」明确禁掉
;
; 背景（E18）：历史上有「覆盖安装后安装目录约 40s 后被删」的说法，7 组对照实验均未复现，
; 无法定因。本版不再继续查第 8 组，而用产品手段把这条不确定路径消除：
; 检测到已安装就明确拒绝，不再进入「同版本覆盖 / 先卸载再安装」的维护页分支。
;
; 为什么不加「是否覆盖」的第二个对话框（P2-4 教训）：
;   P2-4 的缺陷是「原生复选框 + 自定义 MessageBox」对同一件事问了两次，用户选「否」仍被删。
;   这里只做一个**中止型**提示：只有一个「确定」按钮，不承载任何数据决策，
;   因此不存在与其它提示冲突、把用户的否定意见覆盖掉的路径。
;
; 静默模式（/S）绝不能弹窗——那会让脚本/CI 永久挂起。静默时直接以退出码 3 中止。
;
; 失败路径：若 $INSTDIR 解析不到旧安装（例如用户在维护页改了目录），本钩子不会触发，
;   那种情况下安装器走原生逻辑——这是有意的：本钩子只拦「明确的同目录覆盖」。

!macro NSIS_HOOK_PREINSTALL
  ${If} ${FileExists} "$INSTDIR\student-workbench.exe"
    ${If} ${Silent}
      DetailPrint "OnePage 已安装：本版不支持就地覆盖升级，静默安装中止（exit 3）"
      SetErrorLevel 3
      Abort
    ${Else}
      MessageBox MB_ICONSTOP|MB_OK "检测到已安装 OnePage（$INSTDIR）。$\r$\n$\r$\n本版不支持就地覆盖升级，请先卸载旧版本，再安装新版本。$\r$\n$\r$\n卸载时若不想删除数据，请不要勾选「删除应用程序数据」。"
      SetErrorLevel 3
      Abort
    ${EndIf}
  ${EndIf}
!macroend
