/**
 * Public DNS suffix for Ingress hosts generated for an app's web UI (review_app). Nothing inside a
 * cluster knows its public address, so it's configuration. nip.io resolves
 * `<anything>.34.222.0.206.nip.io` to 34.222.0.206, the hack-week cluster's public address; Rancher
 * rewrites sslip.io hosts to the node's private IP (gap log P21), so don't use sslip.io here.
 */
export const DEMO_INGRESS_DOMAIN = '34.222.0.206.nip.io';
