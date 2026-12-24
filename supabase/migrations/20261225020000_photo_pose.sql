-- The shopper photo's body landmarks (MediaPipe Pose, 33 points as fractions of the frame),
-- found in the shopper's browser at upload. Used to find the body in each try-on result for
-- the colour check, and as the "before" for the silhouette check. Points only: no image data.
alter table photos add column if not exists pose jsonb;
