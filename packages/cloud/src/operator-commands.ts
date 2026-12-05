const cloudNode = '/opt/tracker-cloud/node/bin/node';

export const npdLoginCommand = `runuser -u tracker-cloud -- ${cloudNode} /opt/tracker-cloud/app/src/npd-login-cli.ts`;

export const receiptResolveCommand = `runuser -u tracker-cloud -- ${cloudNode} /opt/tracker-cloud/app/src/receipt-resolve-cli.ts`;
