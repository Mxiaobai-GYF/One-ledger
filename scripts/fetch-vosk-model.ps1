# 兼容旧命令：v1.2.0 起语音引擎换成 sherpa-onnx，不再下载 Vosk 模型。
# 这个入口现在转去准备标准档 sherpa-onnx 模型与 VAD。
Write-Host "Vosk 已移除；改为准备 One Ledger 1.2.0 的离线语音模型。" -ForegroundColor Yellow
& (Join-Path $PSScriptRoot "fetch-speech-models.ps1")
exit $LASTEXITCODE
