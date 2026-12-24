-- Optional close-up of the real fabric, shown beside each try-on as "Real fabric": the try-on
-- shows the style, the photo shows what the cloth actually looks like. Stored in the garments
-- bucket under <designer>/<campaign>/fabric/.
alter table designs add column if not exists fabric_image_path text;
