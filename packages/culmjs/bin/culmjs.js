#!/usr/bin/env node
import { main } from '@culmjs/tools/cli'

process.exitCode = await main(process.argv.slice(2))
