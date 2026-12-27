// The build bundles these libraries into this file. See scripts/bundle.mjs.
import * as grpc from '@grpc/grpc-js';
import { fromJSON } from '@grpc/proto-loader';
import { parse } from 'protobufjs';

export { fromJSON, grpc, parse };
