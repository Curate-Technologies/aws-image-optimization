#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { ImageOptimizationStack } from '../lib/image-optimization-stack';
import { FrontendAssetStack } from '../lib/frontend-asset-stack';
import { ReportExportStack } from '../lib/report-export-stack';

// Each stack pins env.account, so CDK refuses to deploy when the active profile is for another
// account.
const REGION = 'us-west-1';

const app = new cdk.App();
new ImageOptimizationStack(app, 'ImgTransformationStack', {
  env: { account: '516314153244', region: REGION }, // grant-iam
});
new FrontendAssetStack(app, 'FrontendAssetStack', {
  env: { account: '230194004232', region: REGION }, // curate-admin
});
new ReportExportStack(app, 'ReportExportStack', {
  env: { account: '230194004232', region: REGION }, // curate-admin
});
