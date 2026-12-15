// Private storage for the CSV files admins export from saved AI charts. The files can hold
// customer data, so nothing here is public, nothing sits behind a CDN, and every file expires
// after a day. Admins download through short-lived links that the backend
// issues after checking their access.

import {
  Stack,
  StackProps,
  RemovalPolicy,
  Duration,
  CfnOutput,
  aws_s3 as s3,
  aws_iam as iam,
} from 'aws-cdk-lib';
import { Construct } from 'constructs';

const EXPORT_LIFETIME_DAYS = 1;
// Covers a 12-month audit period with some margin.
const ACCESS_LOG_LIFETIME_DAYS = 400;

// One folder and one IAM user for each environment.
const ENVIRONMENTS = ['prod', 'dev'];

// The role .github/workflows/rotate-aws-keys.yml in the Curate repo assumes. It was not created
// with CDK.
const KEY_ROTATOR_ROLE_NAME = 'GitHubActionsKeyRotator';

export class ReportExportStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const accessLogBucket = new s3.Bucket(this, 'report-export-access-logs', {
      bucketName: `curate-report-exports-logs-${this.account}`,
      removalPolicy: RemovalPolicy.RETAIN,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      lifecycleRules: [
        { id: 'expire-access-logs', expiration: Duration.days(ACCESS_LOG_LIFETIME_DAYS) },
      ],
    });

    // Versioning stays off: an old version would outlive the expiry rule.
    const exportBucket = new s3.Bucket(this, 'report-exports', {
      bucketName: `curate-report-exports-${this.account}`,
      removalPolicy: RemovalPolicy.RETAIN,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      serverAccessLogsBucket: accessLogBucket,
      lifecycleRules: [
        {
          id: 'expire-report-exports',
          expiration: Duration.days(EXPORT_LIFETIME_DAYS),
          // A worker that dies mid-upload leaves parts that object expiry does not cover.
          abortIncompleteMultipartUploadAfter: Duration.days(EXPORT_LIFETIME_DAYS),
        },
      ],
    });

    const exportUsers = ENVIRONMENTS.map(environment => {
      const user = new iam.User(this, `report-export-user-${environment}`, {
        userName: `report-export-${environment}`,
      });
      const folder = exportBucket.arnForObjects(`${environment}/*`);

      user.addToPolicy(
        new iam.PolicyStatement({
          sid: 'ReadAndWriteOwnExports',
          actions: ['s3:PutObject', 's3:GetObject', 's3:AbortMultipartUpload'],
          resources: [folder],
        })
      );

      // Also refuses everyone else in the account, admins and the shared backend key included,
      // whatever their own policies allow.
      exportBucket.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: `OnlyExportUserIn${environment === 'prod' ? 'Prod' : 'Dev'}`,
          effect: iam.Effect.DENY,
          principals: [new iam.AnyPrincipal()],
          actions: ['s3:GetObject*', 's3:PutObject*'],
          resources: [folder],
          conditions: { StringNotEquals: { 'aws:PrincipalArn': user.userArn } },
        })
      );

      return user;
    });

    // No access key is created here, because its secret would end up in the CloudFormation
    // outputs. The rotation workflow creates the keys and writes them straight to Heroku.
    iam.Role.fromRoleName(this, 'key-rotator', KEY_ROTATOR_ROLE_NAME).addToPrincipalPolicy(
      new iam.PolicyStatement({
        sid: 'RotateReportExportKeys',
        actions: ['iam:ListAccessKeys', 'iam:CreateAccessKey', 'iam:DeleteAccessKey'],
        resources: exportUsers.map(user => user.userArn),
      })
    );

    new CfnOutput(this, 'ReportExportBucket', {
      description: 'Private S3 bucket for AI report exports',
      value: exportBucket.bucketName,
    });
  }
}
