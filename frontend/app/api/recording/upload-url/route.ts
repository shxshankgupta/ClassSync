/**
 * POST /api/recording/upload-url
 *
 * Generates an S3/Cloudflare R2 presigned PUT URL for direct client-side upload
 * of the session recording (.webm).
 *
 * Body: { roomId: string, filename?: string }
 * Returns: { uploadUrl: string, publicUrl: string, sessionId: string, simulated: boolean }
 */

import { NextRequest, NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/server';

export async function POST(req: NextRequest) {
  try {
    const { roomId, filename } = await req.json();

    if (!roomId) {
      return NextResponse.json({ error: 'roomId is required' }, { status: 400 });
    }

    // ── Verify authenticated user and host/co-host permission ────────────────
    const supabase = await createClient();
    const {
      data: { user },
      error: userErr,
    } = await supabase.auth.getUser();

    if (userErr || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: participant } = await supabase
      .from('participants')
      .select('role, removed_by_host')
      .eq('room_id', roomId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (
      !participant ||
      participant.removed_by_host ||
      (participant.role !== 'host' && participant.role !== 'co_host')
    ) {
      return NextResponse.json(
        { error: 'Only host or co-host can record sessions' },
        { status: 403 }
      );
    }

    // Create session record in Supabase
    const { data: sessionRow, error: sessionErr } = await supabase
      .from('sessions')
      .insert({
        room_id: roomId,
        status: 'pending',
      })
      .select()
      .single();

    if (sessionErr || !sessionRow) {
      return NextResponse.json(
        { error: 'Failed to initialize session record: ' + sessionErr?.message },
        { status: 500 }
      );
    }

    const accountId = process.env.R2_ACCOUNT_ID;
    const accessKeyId = process.env.R2_ACCESS_KEY_ID;
    const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    const bucketName = process.env.R2_BUCKET_NAME || 'classsync-recordings';
    const publicDomain = process.env.R2_PUBLIC_DOMAIN;

    const fileKey = `recordings/${roomId}/${sessionRow.id}-${filename || 'session.webm'}`;

    // If Cloudflare R2 credentials are not configured, fall back to Supabase Storage ("recordings" bucket)
    if (!accountId || !accessKeyId || !secretAccessKey) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (!supabaseUrl || !serviceRoleKey) {
        return NextResponse.json(
          { error: 'Neither Cloudflare R2 nor Supabase service role credentials are configured.' },
          { status: 500 }
        );
      }

      const adminClient = createAdminClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false },
      });

      const RECORDINGS_BUCKET = 'recordings';
      const { error: bucketErr } = await adminClient.storage.getBucket(RECORDINGS_BUCKET);
      if (bucketErr) {
        const { error: createBucketErr } = await adminClient.storage.createBucket(
          RECORDINGS_BUCKET,
          { public: true }
        );
        if (createBucketErr && !/already exists/i.test(createBucketErr.message)) {
          return NextResponse.json(
            { error: 'Failed to prepare recordings bucket: ' + createBucketErr.message },
            { status: 500 }
          );
        }
      }

      const { data: signedData, error: signErr } = await adminClient.storage
        .from(RECORDINGS_BUCKET)
        .createSignedUploadUrl(fileKey);

      if (signErr || !signedData) {
        return NextResponse.json(
          { error: 'Failed to create Supabase signed upload URL: ' + signErr?.message },
          { status: 500 }
        );
      }

      const {
        data: { publicUrl },
      } = adminClient.storage.from(RECORDINGS_BUCKET).getPublicUrl(fileKey);

      await adminClient
        .from('sessions')
        .update({ recording_url: publicUrl })
        .eq('id', sessionRow.id);

      return NextResponse.json({
        storageProvider: 'supabase',
        uploadUrl: signedData.signedUrl,
        uploadPath: signedData.path,
        uploadToken: signedData.token,
        publicUrl,
        sessionId: sessionRow.id,
        simulated: false,
      });
    }

    const s3 = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: fileKey,
      ContentType: 'video/webm',
    });

    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 900 });
    const publicUrl = publicDomain
      ? `${publicDomain.replace(/\/$/, '')}/${fileKey}`
      : `https://${accountId}.r2.cloudflarestorage.com/${bucketName}/${fileKey}`;

    // Update session record with recording URL
    await supabase
      .from('sessions')
      .update({ recording_url: publicUrl })
      .eq('id', sessionRow.id);

    return NextResponse.json({
      storageProvider: 'r2',
      uploadUrl,
      publicUrl,
      sessionId: sessionRow.id,
      simulated: false,
    });
  } catch (err: any) {
    console.error('[upload-url] Error generating presigned URL:', err);
    return NextResponse.json(
      { error: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
