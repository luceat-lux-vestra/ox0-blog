#!/usr/bin/env node
import {guardedPublishedCli} from './published-cli.mjs';
await guardedPublishedCli('dispatch');
