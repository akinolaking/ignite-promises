import type {NextConfig} from 'next'
import path from 'node:path'
const config:NextConfig={
  output:'export',images:{unoptimized:true},poweredByHeader:false,
  outputFileTracingRoot:path.resolve(process.cwd(),'..'),
  experimental:{cpus:2},devIndicators:false
}
export default config
