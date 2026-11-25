package Homepage.practice.Item.DTO;

import lombok.AllArgsConstructor;
import lombok.Getter;

/** 업로드 성공 후 프런트엔드에 반환할 상품 ID와 서버 이미지 조회 경로 */
@Getter
@AllArgsConstructor
public class ItemImageResponse {
    private final Long itemId;
    private final String imageUrl;
}
