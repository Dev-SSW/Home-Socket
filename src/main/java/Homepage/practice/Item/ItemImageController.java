package Homepage.practice.Item;

import Homepage.practice.Exception.GlobalApiResponse;
import Homepage.practice.Item.DTO.ItemImageDownloadResponse;
import Homepage.practice.Item.DTO.ItemImageResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;

/** 이미지 전용 API. 접근 권한 public, admin */
@Tag(name = "ItemImage", description = "상품 이미지 관리 API")
@RestController
@RequiredArgsConstructor
public class ItemImageController {
    private final ItemImageService itemImageService;

    /** 아이템 이미지 조회 */
    @GetMapping("/public/item/image")
    public void image(@RequestParam String imageKey, HttpServletResponse response) throws IOException {
        // OCI SDK가 제공한 입력 스트림을 사용하고, try 종료 시 DTO의 close()로 정리
        try (ItemImageDownloadResponse image = itemImageService.download(imageKey)) {
            response.setContentType(image.getContentType());

            // 응답 헤더 설정
            response.setHeader("Cache-Control", "public, no-cache, max-age=0, must-revalidate");
            response.setHeader("X-Content-Type-Options", "nosniff");

            if (image.getContentLength() != null) {
                response.setContentLengthLong(image.getContentLength());
            }
            // image.getInputStream(): OCI에서 이미지 데이터를 읽는 통로
            // response.getOutputStream(): 브라우저로 이미지 데이터를 보내는 통로
            image.getInputStream().transferTo(response.getOutputStream());
        }
    }

    // 기존 아이템 이미지 조회 방식 복구
    @GetMapping("/public/item/{itemId}/image")
    public void image(@PathVariable Long itemId, HttpServletResponse response) throws IOException {
        try (ItemImageDownloadResponse image = itemImageService.download(itemId)) {
            response.setContentType(image.getContentType());
            response.setHeader("Cache-Control", "public, no-cache, max-age=0, must-revalidate");
            response.setHeader("X-Content-Type-Options", "nosniff");

            if (image.getContentLength() != null) {
                response.setContentLengthLong(image.getContentLength());
            }

            image.getInputStream().transferTo(response.getOutputStream());
        }
    }

    /** 최초 등록과 교체를 처리 */
    @PostMapping(value = "/admin/item/{itemId}/image", consumes = "multipart/form-data")
    public ResponseEntity<GlobalApiResponse<ItemImageResponse>> upload(
            @PathVariable Long itemId,
            @RequestParam("file") MultipartFile file) {
        itemImageService.upload(itemId, file);
        ItemImageResponse response = new ItemImageResponse(itemId, "/public/item/" + itemId + "/image");
        return ResponseEntity.ok(GlobalApiResponse.success("상품 이미지를 저장했습니다.", response));
    }

    /** 상품은 유지하고 이미지 연결만 해제 */
    @DeleteMapping("/admin/item/{itemId}/image")
    public ResponseEntity<GlobalApiResponse<?>> delete(@PathVariable Long itemId) {
        itemImageService.delete(itemId);
        return ResponseEntity.ok(GlobalApiResponse.success("상품 이미지 연결을 해제했습니다.", null));
    }
}
