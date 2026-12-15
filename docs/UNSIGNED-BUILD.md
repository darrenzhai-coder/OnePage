# 未签名构建说明（UNSIGNED BUILD）

> 适用产物：`release-out/OnePage_0.2.0_x64-setup.exe`
> 结论先行：**本版安装包与主程序均未做代码签名。** 这不是遗漏，是当前没有可用证书。

## 1. 事实与证据

| 项 | 值 |
|---|---|
| 安装包 | `OnePage_0.2.0_x64-setup.exe`，25,922,534 B，PE32 |
| 主程序 | `student-workbench.exe`，24,721,408 B，PE32+ |
| 安装包 sha256 | `F5DF2BB6A4AD3E7700BB3176889C35142A1EC16FF5DC9C349D4EC470916AC5F9` |
| 主程序 sha256 | `120831B816A409632920AFD116DF425772BB846C5986E41B62C66819EF7EA75E` |

两条独立判据：

1. **PE 证书表长度为 0**（`IMAGE_DIRECTORY_ENTRY_SECURITY` 的 `Size` 字段）：
   ```
   FILE      : release-out\OnePage_0.2.0_x64-setup.exe
     PE magic: 0x10B (PE32)
     IMAGE_DIRECTORY_ENTRY_SECURITY: VirtualAddress=0x0  Size=0
     => PE 证书表长度 = 0 (即未签名)
   FILE      : release-out\student-workbench.exe
     PE magic: 0x20B (PE32+)
     IMAGE_DIRECTORY_ENTRY_SECURITY: VirtualAddress=0x0  Size=0
     => PE 证书表长度 = 0 (即未签名)
   ```
2. **`signtool verify /pa /v` 明确报「找不到签名」**：
   ```
   > signtool verify /pa /v release-out\OnePage_0.2.0_x64-setup.exe
   Verifying: release-out\OnePage_0.2.0_x64-setup.exe
   SignTool Error: No signature found.
   Number of files successfully Verified: 0
   Number of warnings: 0
   Number of errors: 1
   ```

本机也没有可用证书（`Cert:\CurrentUser\My` 下无 `-CodeSigningCert`），所以不存在「有证书但忘了签」的情况。

## 2. 用户会遇到什么

未签名的可执行文件在 Windows 上会被 SmartScreen / 「已保护你的电脑」拦截，通常表现为：

- 双击后弹出蓝色窗口：**「Windows 已保护你的电脑」**，正文类似「Microsoft Defender SmartScreen 阻止了无法识别的应用启动」；
- 只能看到「不运行」按钮，「运行」藏在「更多信息」里。

**这不是病毒告警，是「未知发布者」告警**——因为文件没有可用签名链。首次运行时需要手动放行一次。

## 3. SmartScreen 绕过步骤（给最终用户）

1. 双击 `OnePage_0.2.0_x64-setup.exe`；
2. 若出现蓝色「Windows 已保护你的电脑」：
   - 点正文左下的 **「更多信息」**（More info）；
   - 出现发布者「**未知发布者**」和 **「仍要运行」**（Run anyway）按钮；
   - 点 **「仍要运行」**，安装程序继续；
3. 之后就是正常安装向导。同一台机器上后续运行 `student-workbench.exe` 一般不再拦截（已记录本地信任），但换机器会重新拦截。

若被组策略 / 企业环境彻底禁止未签名程序运行，本版**无法绕过**——那不是 SmartScreen 提示，而是策略拒绝；只能自建证书或采购代码签名证书后重新签名分发。

## 4. 交付校验（替代签名信任）

因为发不出签名，交付时用 **sha256 自校验**来建立最低限度的完整性保证：

```powershell
# 计算
Get-FileHash .\OnePage_0.2.0_x64-setup.exe -Algorithm SHA256

# 或
certutil -hashfile .\OnePage_0.2.0_x64-setup.exe SHA256
```

期望值（应逐字符相等）：

```
F5DF2BB6A4AD3E7700BB3176889C35142A1EC16FF5DC9C349D4EC470916AC5F9
```

不一致 → **不要安装**，文件在传输中被改动或损坏。

## 5. 怎么才算补上这件事

以下三条任一完成，本文件即可作废并改成签名说明：

1. 采购 OV/EV 代码签名证书（含 USB token 或云 HSM），`signtool sign /a /fd sha256 /tr <时间戳> /td sha256`，
   再 `signtool verify /pa /v` 通过；
2. 使用自签名证书**仅限内部/教学分发**：`New-SelfSignedCertificate` + 导出的 `.cer` 由用户手动导入
   「受信任的根证书颁发机构」——注意这比 SmartScreen 更难操作，对普通用户帮助有限；
3. 通过 Microsoft Store / MSIX 打包分发（由商店托管签名）。

## 6. 未验证 / 未做

- 未在**真实被 SmartScreen 拦截**的干净机器上截图记录该弹窗（本机文件来自本地构建，无 Mark-of-the-Web，
  因此本机双击不会被拦截，无法就地复现）；第 2、3 节的操作步骤来自 Windows 通用行为与常识，
  **属文档说明，非本机实测**。
- 未做时间戳服务（timestamping）相关验证（无证书可签，无从验证）。
- 未验证企业组策略场景下的表现。
