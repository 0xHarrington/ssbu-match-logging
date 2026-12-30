import bfImage from '../assets/stages/bf.avif';
import fdImage from '../assets/stages/fd.avif';
import ps2Image from '../assets/stages/ps2.avif';
import sbfImage from '../assets/stages/sbf.avif';
import tncImage from '../assets/stages/tnc.avif';
import kalosImage from '../assets/stages/kalos.avif';
import hollowImage from '../assets/stages/hollow.avif';
import yoshisImage from '../assets/stages/yoshis.avif';
import smashvilleImage from '../assets/stages/smashville.avif';

// Stage-name -> image map with literal key inference (`satisfies` instead of
// an index-signature annotation, so `keyof` stays the union of actual stage
// names). Yoshi's Story can't be picked, but older matches were played on it
// and still need its picture.
const STAGE_IMAGES = {
  'Battlefield': bfImage,
  'Small Battlefield': sbfImage,
  'Final Destination': fdImage,
  'Pokemon Stadium 2': ps2Image,
  'Smashville': smashvilleImage,
  'Town & City': tncImage,
  'Kalos Pokemon League': kalosImage,
  'Yoshi\'s Story': yoshisImage,
  'Hollow Bastion': hollowImage,
} satisfies Record<string, string>;

/** Shared stage-name -> image lookup. Exported as Record<string, string> so
 *  callers can index it with dynamic stage names off match rows. */
export const stageImages: Record<string, string> = STAGE_IMAGES;

/** The 8 stages that can be picked, in picker order. Typed
 *  against the literal keys of STAGE_IMAGES so a typo/renamed stage fails to
 *  compile instead of silently falling back to a placeholder texture. Yoshi's
 *  Story is deliberately excluded (see STAGE_IMAGES above). */
export const ACTIVE_STAGES: (keyof typeof STAGE_IMAGES)[] = [
  'Battlefield',
  'Small Battlefield',
  'Final Destination',
  'Pokemon Stadium 2',
  'Smashville',
  'Town & City',
  'Kalos Pokemon League',
  'Hollow Bastion',
];

/** Labels short enough for a four-across stage picker in a narrow window. */
export const STAGE_SHORT_NAMES: Record<string, string> = {
  'Battlefield': 'Battlefield',
  'Small Battlefield': 'Small BF',
  'Final Destination': 'Final D',
  'Pokemon Stadium 2': 'PS2',
  'Smashville': 'Smashville',
  'Town & City': 'Town',
  'Kalos Pokemon League': 'Kalos',
  'Hollow Bastion': 'Hollow',
};
