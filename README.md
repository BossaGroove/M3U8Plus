# M3U8 Plus [直接下载](#下载可执行包)
M3U8 Plus是基于Electron框架开发的一款可以下载、播放HLS视频流的APP，功能特点如下：

| 功能 | 支持 |
| :-- | --: |
| HLS协议点播源 | ✓ |
| 自定义Http协议头下载 | ✓ |
| 自定义KEY和IV解密 | ✓ |
| 本地M3U8文件下载 | ✓ |
| HLS协议直播源 | ✓ |
| 标准 AES-128-CBC加密 | ✓ |
| 标准 AES-196-CBC加密 | ✓ |
| 标准 AES-256-CBC加密 | ✓ |
| 非标准 AES-*-CBC加密 | ㄨ(可定制) |

# 流程原理图

---

<div align="center">
	<br>
	<img width="1024" src="resource/flowchart.png" alt="M3U8 Plus">
	<br>
</div>

---

# 获取M3U8视频地址

在chrome浏览器打开视频网页，按下F12,页签点击到Network页面，在Filter框里输入"m3u8",然后按F5刷新页面，如果网页里的视频使用的是HLS源，就可以在这里捕获到视频流地址，然后选中右键 Copy -> Copy Link Address.
提供m3u8源地址，下载并无损转码Mp4文件

# 下载可执行包

## Github 下载
## [Releases下载](https://github.com/BossaGroove/M3U8Plus/releases)


# 运行源码
### NodeJS开发环境搭建

安装 NodeJS 22.12 或更高版本，[NodeJs Download](http://nodejs.cn/download/)

### Clone 代码

在任意文件夹下新建一个文件夹存放代码，并执行以下命令
```
cd newdir

git clone https://github.com/BossaGroove/M3U8Plus.git .
```
### Yarn 环境安装

```
npm install yarn -g
```

### Package 依赖安装

```
yarn
```
### 运行M3U8 Plus（开发模式）

```
yarn dev
```

首次运行时会自动下载 Electron。

### 类型检查与构建

```
yarn typecheck
yarn build
```

### 项目结构

| 路径 | 说明 |
| :-- | :-- |
| `src/main/` | 主进程：窗口、托盘、IPC、下载、解密、FFmpeg 合并、本地视频协议 |
| `src/preload/` | 预加载脚本：在沙箱中向界面暴露 `window.api` |
| `src/renderer/` | 界面：Vue 3 + Element Plus（主窗口 `index.html`、播放器 `player.html`） |
| `src/shared/` | 主进程与界面共用的类型与 IPC 通道定义 |
| `resource/icon/` | 应用与托盘图标 |
| `electron.vite.config.ts` | electron-vite 构建配置 |

### 打包发布

```
//windows 平台打包
yarn pack-win

//mac 平台打包
yarn pack-mac

```

### Enjoy it
