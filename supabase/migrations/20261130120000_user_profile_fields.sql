ALTER TABLE users
 ADD COLUMN job_title text CHECK(job_title IS NULL OR length(job_title) <= 120),
 ADD COLUMN phone text CHECK(phone IS NULL OR length(phone) <= 50),
 ADD COLUMN bio text CHECK(bio IS NULL OR length(bio) <= 500),
 ADD COLUMN show_email boolean NOT NULL DEFAULT true,
 ADD COLUMN show_job_title boolean NOT NULL DEFAULT true,
 ADD COLUMN show_phone boolean NOT NULL DEFAULT false,
 ADD COLUMN show_bio boolean NOT NULL DEFAULT true;
