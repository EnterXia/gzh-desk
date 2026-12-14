import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'

// 只传源码至 stdin，不挂载宿主目录、不拉镜像、不继承宿主密钥。
export async function inspectGo(draft) {
  const blocks = [...draft.matchAll(/^```go[ \t]*\r?\n([\s\S]*?)^```/gim)]
  const reports = []
  for (const [, code] of blocks) {
    if (!/^package\s+\w+/m.test(code) || code.length > 32000 || reports.length >= 3) {
      reports.push({ status: '未运行，片段或超出限制' })
      continue
    }
    const name = 'desk-go-' + randomUUID()
    const script = /^func\s+(Test|Benchmark)\w*\(/m.test(code)
      ? 'cat > sample_test.go && go test -vet=off -timeout 5s -bench=. -benchtime=100ms sample_test.go'
      : /^func\s+main\s*\(/m.test(code)
        ? 'cat > main.go && go run main.go'
        : 'cat > sample.go && go build sample.go'
    const args = [
      'run',
      '--pull=never',
      '--rm',
      '-i',
      '--name',
      name,
      '--network=none',
      '--read-only',
      '--user=65534:65534',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges',
      '--memory=768m',
      '--cpus=1',
      '--pids-limit=96',
      '--tmpfs=/tmp:rw,exec,size=384m',
      '-w',
      '/tmp',
      '-e',
      'GOCACHE=/tmp/cache',
      '-e',
      'GOPROXY=off',
      '-e',
      'GOTOOLCHAIN=local',
      '-e',
      'CGO_ENABLED=0',
      'golang:1.27.1-alpine',
      'timeout',
      '35',
      'sh',
      '-c',
      script,
    ]
    const report = await new Promise((resolve) => {
      const proc = execFile('docker', args, { timeout: 45000, maxBuffer: 65536 }, (error, out, err) => {
        if (error?.killed) execFile('docker', ['kill', name], () => {})
        const unavailable =
          error?.code === 125 || error?.code === 'ENOENT' || /docker daemon|docker API/i.test(err)
        resolve({
          command: script,
          status: unavailable ? '环境不可用' : error ? '失败' : '通过',
          output: (out + err).slice(-2500),
        })
      })
      proc.stdin?.on('error', () => {})
      proc.stdin?.end(code)
    })
    reports.push(report)
  }
  return reports
}
