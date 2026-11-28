# Install on Windows

## 1. Download

Choose one:

- **Installer (recommended):** download the `windows-x64-setup.exe` asset from the [latest release](https://github.com/luoliguang/ClickPulse-Social/releases/latest), run it, and follow the setup wizard. It installs ClickPulse to `%LOCALAPPDATA%\Programs\ClickPulse Social` and adds Start-menu shortcuts; you can uninstall it from **Settings → Apps**.
- **Portable ZIP:** [download the portable ZIP](https://github.com/luoliguang/ClickPulse-Social/releases/latest) for Windows 10/11 x64, or use [Scoop](package-managers.md#windows-scoop-bucket). Extract the entire folder to a permanent location, then open **ClickPulse.exe**.

The installer is a convenience wrapper around the same portable files; it does not sign the app.

## 2. First launch

ClickPulse isn't signed yet. If **Microsoft Defender SmartScreen** appears, select **More info → Run anyway**, when offered. For other blocks, see [security help below](#windows-security-prompts).

![ClickPulse on Windows](images/install-windows-first-launch.png)

## 3. Recording access

Windows needs no additional keyboard or mouse permission. Check that **Recording** appears, then type and click to see the counts increase.

![Recording status in the Windows Mini window](images/install-windows-recording.png)

## Common questions

**Missing WebView2?** Install [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/#download-section), then reopen ClickPulse.

<a id="windows-security-prompts"></a>

<details>
<summary>Smart App Control or error 4551?</summary>

Smart App Control can block ClickPulse and has no individual-app exception. On a managed PC, ask your administrator. See [Microsoft's guidance](https://support.microsoft.com/en-us/windows/security/threat-malware-protection/smart-app-control-frequently-asked-questions).

</details>

**How do I update?** Open **Settings → Application → Check for updates**, then **Update & restart**. Daily checks can be turned off. Version 0.2.0 or earlier needs one manual update. Installer and portable installs update the same way.

**Installed with Scoop?** Quit ClickPulse, then run `scoop update clickpulse`. See [package-manager updates](package-managers.md#windows-scoop-bucket).

**Where is my history?** In `%LOCALAPPDATA%\ClickPulse`, unless you selected another folder. Updating or removing the program keeps it.

**Why did closing the window keep it running?** Choose **Quit ClickPulse** from the tray menu to stop recording.

From 0.3.1, normal installations download updates automatically and wait for **Update & restart**. WinGet and Scoop installations show their upgrade command instead. Missing startup paths are repaired when you next open ClickPulse.
