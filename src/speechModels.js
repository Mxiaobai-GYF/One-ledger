/**
 * 离线语音模型资产信息。发版前由打包脚本核对 ZIP 的 SHA-256 与体积。
 */
export const STANDARD_MODEL = {
  asset: 'OneLedger-1.2.0-standard-zh14m.zip',
  dir: 'standard-zh14m',
  label: '标准 · 中文流式 Zipformer',
  note: '随 App 内置，开箱即用，边说边出字。',
}

const RELEASE_TAG = 'v1.2.0'
const REPO = 'Mxiaobai-GYF/One-ledger'

const gh = (asset) => `https://github.com/${REPO}/releases/download/${RELEASE_TAG}/${asset}`

/**
 * 高精度模型（SenseVoiceSmall int8）：239MB 的 ONNX + tokens.txt，压成 ZIP 约 153MB。
 * 顺序即尝试顺序：GitHub 直连 → 国内加速镜像，失败/中断后自动换下一个源续传。
 */
export const HIGH_MODEL = {
  asset: 'OneLedger-1.2.0-precise-model.zip',
  sha256: '458e53119713252cf905f7dc70c842fd8632b4f2b748dd4d5b6ee1617262f476',
  sizeBytes: 160304482,
  installBytes: 239549735,
  label: '高精度 · SenseVoiceSmall int8',
  note: '松手后识别，自动加标点，中英混合更稳。数据不离开手机。',
  urls: [
    gh('OneLedger-1.2.0-precise-model.zip'),
    `https://gh-proxy.com/${gh('OneLedger-1.2.0-precise-model.zip')}`,
    `https://ghfast.top/${gh('OneLedger-1.2.0-precise-model.zip')}`,
    `https://ghproxy.net/${gh('OneLedger-1.2.0-precise-model.zip')}`,
  ],
}
