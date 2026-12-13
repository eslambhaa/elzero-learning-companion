import React from 'react';
import Image from 'next/image';

const icons: Record<string, string> = {
  HTML: 'html',
  CSS: 'css',
  JavaScript: 'javascript',
  Reactjs: 'react',
  'Command Line': 'extra1',
  Jest: 'extra2',
  TypeScript: 'extra3',
  SASS: 'extra4',
};

export function CourseIcon({
  name,
  showcase = false,
}: {
  name: string;
  showcase?: boolean;
}) {
  const extra = ['Command Line', 'Jest', 'TypeScript', 'SASS'].includes(name);
  const size = showcase ? 17 : extra ? 18 : 30;
  return (
    <Image
      src={`/design/${showcase ? 'login-' : ''}${icons[name]}.svg`}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
    />
  );
}
